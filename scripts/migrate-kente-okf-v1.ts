import { migrateOkfSkillBundleToKenteV1, validateOkfSkillBundle } from "../server/okf-skills.js";

const result = await migrateOkfSkillBundleToKenteV1();
const validation = await validateOkfSkillBundle();

if (!validation.valid) {
  console.error(JSON.stringify(validation, null, 2));
  process.exitCode = 1;
} else {
  console.log(`Migrated ${result.migrated} skills to okf.kente/v1.`);
}
