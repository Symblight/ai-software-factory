# <NAME> — global stub

The instructions live in the factory repo; this copy only points to them, so it never drifts. Install: factory
`README.md` → Setup (the frontmatter above is copied from the source `SKILL.md`).

```
FACTORY_DIR = <PATH_TO_FACTORY>   # absolute path to the local spec-factory repo (set on install)
IDEAS_INBOX = ~/ideas/inbox       # factory-start only
```

1. `FACTORY_DIR` still `<PATH_TO_FACTORY>` → stop: "set FACTORY_DIR in ~/.claude/skills/<NAME>/SKILL.md (factory README →
   Setup)".
2. Read the committed instructions — the same commit `git archive HEAD` copies:
   `git -C "$FACTORY_DIR" show HEAD:specs/templates/<NAME>/SKILL.md`. Fails → stop: "commit the factory first".
3. Follow them exactly, using `FACTORY_DIR` and `IDEAS_INBOX` above in place of their `## Config` values.
