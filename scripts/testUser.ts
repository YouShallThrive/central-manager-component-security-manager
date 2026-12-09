// Local browser scripts require an explicitly supplied disposable test identity.
// No shared login credential is bundled with this repository.
export const TEST_USER = {
  email: process.env.TEST_USER_EMAIL ?? "",
  password: process.env.TEST_USER_PASSWORD ?? "",
  name: "Test Agent",
} as const;
