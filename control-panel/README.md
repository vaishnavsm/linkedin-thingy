# control-panel

```bash
cp .env.example .env
bun install
bun run db:generate
bun run db:migrate
bun run dev
```

`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are optional.
