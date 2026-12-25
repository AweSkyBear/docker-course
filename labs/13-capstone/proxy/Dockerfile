# syntax=docker/dockerfile:1
# nginx that never runs as root: UID 101, port 8080, pid and temp files under /tmp.
FROM nginxinc/nginx-unprivileged:1.30-alpine
COPY proxy/default.conf /etc/nginx/conf.d/default.conf
COPY web/ /usr/share/nginx/html/
