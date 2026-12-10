# KENTE governed SDLC harness

The local pilot adds durable preparation tasks to **My work**, preserving the existing artifact editors, human Apply controls and approval gates. `HARNESS_ENABLED` remains off by default until live quality and human review gates are met.

- [Architecture and research](architecture.md)
- [Startup, backup/restore, API and evaluation guide](operations.md)
- [Implementation validation and release status](validation.md)
- [Guided assistant interview validation](guided-interview-validation-2026-10-23.md)
- [Project chat validation](project-chat-validation-2026-10-26.md)
- [Project chat image-paste validation](project-chat-images-validation-2026-10-26.md)
- [Project chat stale-worker fix](project-chat-worker-refresh-2026-10-26.md)

The implementation preserves pre-existing uncommitted work. It does not change the configured model or enable durable execution on the existing Cloudflare deployment.
