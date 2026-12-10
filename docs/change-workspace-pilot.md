# KENTE change workspace pilot

Start Vite with `VITE_CHANGE_WORKSPACE=true` and open **My work**. The flag is off by default. **Open existing workspace** takes you back to the existing experience. The compact layout also has a My Work (pilot) option.

The pilot shows the current project's existing work queue. Open a task for detail. Pending section text proposals show a paragraph diff and attributed references; other work goes through the existing workspace. Apply checks the revision displayed in the diff in addition to existing governance checks. An applied proposal is not an approval or a publish. Structured and visual proposals keep their native review surface.

## Verification

- `node --import tsx --test tests/change-workspace.test.ts`
- `./node_modules/.bin/tsc --noEmit`
- `./node_modules/.bin/tsc -p tsconfig.server.json --noEmit`
- In a disposable project, open a text proposal in My Work, compare old and new text, reload the diff link, and check Back and Forward. Apply as an authorized author; repeat with a competing edit and confirm the decision is rejected rather than overwriting it.
- Repeat at mobile width and with the flag off. Do not use production data or publish anything.

This is the first UI and governance slice, not a migration: no schema, storage, authentication, Azure DevOps, native OpenSpec or skill catalog rollout is bundled here.
