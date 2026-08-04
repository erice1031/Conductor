# Contributing

Before submitting a change:

```bash
npm install
npm run check
```

Keep provider-specific code outside `packages/core`. Add an architecture
decision record for changes that materially alter dependency direction,
persistence, security boundaries, or task lifecycle.

Tests must cover approval and failure paths, not only successful execution.
Never commit credentials, runtime data, or generated workspaces.
