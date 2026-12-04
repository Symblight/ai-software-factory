# Tech overview

## Summary

- One small service.

## Context

- Runtime: Node.js 20 · Storage: SQLite file

## Dependencies

| Package | Version | Why |
|---|---|---|
| express | 4.19 | http server |

## Components

| Component | Responsibility |
|---|---|
| api | serves the routes |

## External APIs

| API | Use |
|---|---|
| Stripe | payments |

## Interfaces

- `GET /hello` → 200 `hello`

## Run & deploy

- Deploy target: fly.io · cost 0

## Build order

1. api

## Decisions

- SQLite over Postgres: one file
