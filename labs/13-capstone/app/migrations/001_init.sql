CREATE TABLE monitors (
  id               integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name             text        NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  url              text        NOT NULL,
  interval_seconds integer     NOT NULL DEFAULT 60 CHECK (interval_seconds >= 10),
  next_check_at    timestamptz NOT NULL DEFAULT now(),
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX monitors_due ON monitors (next_check_at);

CREATE TABLE checks (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  monitor_id integer     NOT NULL REFERENCES monitors (id) ON DELETE CASCADE,
  ok         boolean     NOT NULL,
  status     integer,
  latency_ms integer     NOT NULL,
  error      text,
  checked_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX checks_latest ON checks (monitor_id, checked_at DESC, id DESC);
