# One front door: a reverse proxy

> After this lesson you can put one nginx container in front of several services, route by path, pass
> on who the real caller was, and work out the cause of a `502 Bad Gateway` from the log.

## Why it matters

Your application now has a web frontend on port 3000 and an API on port 3001. Users should not have to
type port numbers. The browser treats the two ports as different origins, so you need CORS headers.
Both need HTTPS. And every new service means another port to open, another certificate and another
hole in the firewall.

Practically every production setup solves this in the same way: one server in front that accepts all
requests and hands each one to the right service. It is called a **reverse proxy**. You will configure
one in twenty lines, and you will learn what it is telling you when it answers 502.

## What a reverse proxy does

A normal (forward) proxy sits in front of *clients* and speaks for them to the internet. A **reverse
proxy** sits in front of *servers* and speaks for them to the clients.

```text
                       ┌────────────── frontend network ─────────────┐
browser ──► host:8080 ─┼─► proxy:80 ──  /      ──►  web:3000          │
                       │            └─  /api/  ──►  api:3000          │
                       └─────────────────────────────────────────────┘
```

- **One published port.** Only the proxy has `-p`. Web and API are reachable by name on the network,
  and from nowhere else.
- **One origin.** To the browser, everything comes from `localhost:8080`, so no CORS is needed.
- **One place** for HTTPS, compression, request limits and access logs.

::: tip 🌉 Bridge
If you have used a dev server with a proxy setting (`server.proxy` in Vite, for instance), you have
already used one: requests to `/api` go to the backend, the rest is the frontend. A reverse proxy is
the production version of that setting. A router in a web framework does the same, one level further
in: it picks a function by path, and the proxy picks a container.
:::

## A minimal nginx configuration

The official image reads every `*.conf` file in `/etc/nginx/conf.d/`. The file `default.conf` ships
with the image, and you replace it with a read-only bind mount.

```nginx
server {
    listen 80;

    proxy_set_header Host              $http_host;
    proxy_set_header X-Forwarded-For   $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;

    location /api/ {
        proxy_pass http://api:3000/;
    }

    location / {
        proxy_pass http://web:3000;
    }
}
```

```bash
docker run -d --name proxy --network frontend -p 8080:80 -v "${PWD}/proxy/default.conf:/etc/nginx/conf.d/default.conf:ro" nginx:alpine
```

`location` selects by the beginning of the path, and the longest match wins, so `/api/users` goes to
the API and everything else goes to web. The names `api` and `web` are resolved by Docker's DNS.

### The slash that changes everything

Compare the two `proxy_pass` lines. One ends in a slash after the port, and the other does not:

| Configuration | Request | What the service receives |
| --- | --- | --- |
| `location /api/ { proxy_pass http://api:3000/; }` | `/api/users` | `/users` |
| `location /api/ { proxy_pass http://api:3000; }` | `/api/users` | `/api/users` |

With a path (even just `/`), nginx replaces the matched prefix. Without one, it passes on the original
path. Neither is wrong. It depends on whether your API knows about the `/api` prefix. An unexpected
**404 from the API** behind a proxy is usually this slash. The API's log shows the path that actually
arrived.

### Checking and reloading

```bash
docker exec proxy nginx -t
docker exec proxy nginx -s reload
```

The first command checks the syntax. The second loads a new configuration without dropping
connections.

## Who is calling? X-Forwarded headers

Behind a proxy, the API sees every connection coming from the proxy. The visitor's address and the
fact that they used HTTPS are lost, unless the proxy passes them on in headers:

| Header | Content | Used for |
| --- | --- | --- |
| `X-Forwarded-For` | Address of the original client | Logs, rate limits |
| `X-Forwarded-Proto` | `http` or `https` | Building links, secure cookies |
| `Host` | The host name the client asked for | Virtual hosts, links |

Now the important part: **anyone can send these headers**. A client may add
`X-Forwarded-For: 1.2.3.4` to a request. If your application trusts it, visitors can forge their
address and bypass your rate limit. Two rules prevent that:

1. The outermost proxy **overwrites** the header with `$remote_addr`, as in the configuration above. You
   will often see `$proxy_add_x_forwarded_for` in examples. It *appends* to whatever the client sent.
   That is right for a proxy behind another trusted proxy, and wrong for the front door if the
   application reads the first entry.
2. The application trusts the header **only** when the request comes from the proxy. Frameworks have a
   setting for it, such as `trust proxy` in Express. Since the API publishes no port, nobody can go
   around the proxy anyway.

With Docker Desktop, the address you see will be an internal one belonging to Docker, because the
connection has already passed through the virtual machine. On a Linux server you normally see the real
client.

## HTTPS

The proxy is where HTTPS ends: it holds the certificate, decrypts, and speaks plain HTTP to the
containers behind it. This is called **TLS termination**. On a private network on one host, plain HTTP
behind the proxy is normal practice.

With nginx you obtain and renew the certificates yourself, typically with certbot. **Caddy** is a
reverse proxy that does this on its own. The entire configuration for the setup above:

```text
example.com {
    handle_path /api/* {
        reverse_proxy api:3000
    }
    handle {
        reverse_proxy web:3000
    }
}
```

If `example.com` points to the server and ports 80 and 443 are published, Caddy requests a certificate
from Let's Encrypt, renews it, redirects HTTP to HTTPS and sets the `X-Forwarded-*` headers. Give it a
named volume at `/data`, where it stores the certificates. Otherwise every new container requests new
ones, and you will run into the issuer's limits.

Traefik is a third popular option that reads its routes from container labels. To do so it needs
access to the Docker socket, which is a serious privilege; see
[module 10](/modules/10-security/01-threat-model). In this course we use nginx, because it is what you
will most often find in existing systems.

## 502 Bad Gateway, decoded

A 502 does *not* mean that nginx is broken. On the contrary: nginx is running and says "I tried to
reach the service behind me, and did not get a valid answer". So do not look at the browser, look at
the proxy's log:

```bash
docker logs proxy
```

```text
[error] 30#30: *1 connect() failed (111: Connection refused) while connecting to upstream, client: 172.18.0.1, server: , request: "GET /api/ HTTP/1.1", upstream: "http://127.0.0.1:3000/", host: "localhost:8080"
```

Everything you need is in there: the **reason** (`Connection refused`) and the **upstream** (the
address nginx tried). In nginx, "upstream" is the service behind the proxy. Compare the two:

| In the log | Cause | Fix |
| --- | --- | --- |
| Refused, upstream is `127.0.0.1` | The proxy points at itself. Its `localhost` is the proxy container | Use the service's name |
| Refused, upstream is `172.x.x.x` | Right container, but nothing listens there: the app crashed, is still starting, uses another port, or binds `127.0.0.1` | Check the app's log and listening address |
| `Host is unreachable` or a timeout on a `172.x` address | The address belonged to a container that is gone | See the next section |
| `host not found in upstream "api"` and the proxy exits | The name did not exist when nginx *started* | Same network? Start the service first |
| `upstream prematurely closed connection` | The app accepted the request and crashed while handling it | Read the app's log |

Its relative **504 Gateway Timeout** means that nginx reached the service, or waited for it, and got no
answer in time (60 seconds by default). Look for a slow query or a blocked application.

## The stale address problem

Here is a failure that appears only after a deployment. Everything works. You replace the `api`
container with a new version. The new container is healthy, and yet the proxy answers 502 until
somebody restarts it.

nginx resolves the names in `proxy_pass` **once, when it loads its configuration**, and keeps the
addresses. The new container received a different IP address, and nginx is still calling the old one.
There are two solutions:

**Reload the proxy** as a step of every deployment: `docker exec proxy nginx -s reload`.

**Resolve at run time.** If `proxy_pass` contains a variable, nginx looks the name up while handling
requests. For that it needs to know a DNS server, and you know the address of Docker's:

```nginx
resolver 127.0.0.11 valid=5s;

location /api/ {
    set $api http://api:3000;
    rewrite ^/api/(.*)$ /$1 break;
    proxy_pass $api;
}
```

`valid=5s` limits how long an answer is cached. Note the `rewrite`: with a variable, nginx no longer
replaces the prefix for you, so you do it explicitly. As a bonus, nginx now starts even when `api` does
not exist yet, and answers 502 for that path until it does.

Recent open source versions of nginx (1.27.3 and later) can also re-resolve names inside an `upstream`
block, using the `resolve` parameter. The variable method works in every version, which is why you see
it so often. Caddy looks names up as it connects and does not have the problem.

## ▶ Walkthrough

<SequencePlayer
  title="One page load through the front door"
  :actors="[
    { id: 'browser', label: 'browser', icon: '🌐' },
    { id: 'proxy', label: 'proxy', icon: '🚪' },
    { id: 'web', label: 'web', icon: '🖼️' },
    { id: 'api', label: 'api', icon: '⚙️' },
  ]"
  :steps="[
    { from: 'browser', to: 'proxy', label: 'GET localhost:8080/', say: 'The browser knows a single address: port 8080, the only published port.' },
    { from: 'proxy', to: 'web', label: 'GET / to web:3000', say: 'The path is slash, so the general location applies. The proxy sends the request to web by name.' },
    { from: 'web', to: 'browser', label: 'HTML page', kind: 'res', say: 'Web returns the page, and the proxy passes it on.' },
    { from: 'browser', to: 'proxy', label: 'GET /api/entries', say: 'A script on the page calls the API. It is the same origin, so no CORS rules get in the way.' },
    { from: 'proxy', to: 'proxy', label: 'strip /api, set headers', kind: 'self', say: 'The location for slash api matches. The proxy strips the prefix and writes the address of the caller into X-Forwarded-For.' },
    { from: 'proxy', to: 'api', label: 'GET /entries to api:3000', say: 'The API receives a plain request on the private network.' },
    { from: 'api', to: 'browser', label: '200 JSON', kind: 'res', say: 'The answer goes back through the proxy to the browser.' },
    { label: 'api replaced, new IP address', over: ['proxy', 'api'], say: 'Later you deploy a new API container. It has the same name and a different IP address.' },
    { from: 'proxy', to: 'browser', label: '502 Bad Gateway', kind: 'error', say: 'Nginx still uses the address it looked up at startup, so it answers 502.' },
    { from: 'proxy', to: 'api', label: 'reload or resolver: 200', kind: 'event', say: 'After a reload, or with the resolver configuration, nginx finds the new address and everything works again.' },
  ]"
/>

## Common pitfalls

::: warning localhost in proxy_pass
`proxy_pass http://localhost:3000` is the most frequent cause of a 502 in a containerised nginx. It was
correct when nginx and the app shared a server. In a container, use the service's name.
:::

::: warning Publishing the services as well
If you add `-p 3000:3000` to the API "for testing" and leave it, clients can bypass the proxy, including
its HTTPS and its limits, and can forge `X-Forwarded-For`. Test with `docker exec` or publish on
`127.0.0.1`.
:::

::: warning Starting the proxy first
With names written directly in `proxy_pass`, nginx exits if one cannot be resolved at startup:
`host not found in upstream`. Start the proxy last, use the resolver variant, or let Compose handle the
order.
:::

::: warning Editing the config and expecting an effect
nginx reads its configuration at startup or on reload. After editing the mounted file, run `nginx -t`
and then `nginx -s reload`.
:::

## Quiz

<Quiz :questions="[
  { q: 'nginx answers 502, and its log shows <code>upstream: http://127.0.0.1:3000/</code>. What is wrong?', options: ['nginx has crashed and must be restarted', 'The port of the proxy is not published', 'The proxy is calling itself, not the API container', 'The API returned an invalid certificate'], answer: 2, explain: '127.0.0.1 inside the proxy container is the proxy container. Use the name of the API container in proxy_pass.' },
  { q: 'With <code>location /api/ { proxy_pass http://api:3000/; }</code>, what does the API receive for <code>/api/users</code>?', options: ['<code>/users</code>', '<code>/api/users</code>', '<code>/api//users</code>', '<code>/</code>'], answer: 0, explain: 'Because proxy_pass ends in a path (the slash), nginx replaces the matched prefix. Without that slash the full path would be passed on.' },
  { q: 'Why should the outermost proxy set <code>X-Forwarded-For</code> to <code>$remote_addr</code>?', options: ['Because it is shorter than the alternative', 'Because the container has no IP address', 'Because nginx cannot append to headers', 'Because clients can send a forged value'], answer: 3, explain: 'Overwriting discards whatever the client sent. Appending keeps the forged entry at the front, where many applications read it.' },
  { q: 'You recreated the API container. It is healthy, but the proxy returns 502 until it is reloaded. Why?', options: ['The new container needs a published port', 'nginx looked the name up only once, at startup', 'The access log of the proxy was full', 'The network was deleted with the old container'], answer: 1, explain: 'nginx keeps the address from when it loaded the configuration. Reload it, or use a resolver together with a variable in proxy_pass.' },
  { q: 'Which containers need a published port in this setup?', options: ['All of them', 'The API and the proxy', 'Only the proxy', 'None, because they share a network'], answer: 2, explain: 'The proxy reaches the others by name on the shared network. Only traffic from outside Docker needs a published port.' },
]" />

## Key takeaways

- A **reverse proxy** gives many services one address, one origin and one place for HTTPS.
- Publish **only the proxy**. Everything else is reached by name on the private network.
- The **trailing slash** on `proxy_pass` decides whether the prefix is stripped.
- `X-Forwarded-*` headers can be forged. The front door **overwrites** them.
- **502** means that the proxy could not get an answer. Its log names the reason and the address it tried.
- nginx caches addresses at startup. **Reload** after replacing containers, or use a **resolver**.
