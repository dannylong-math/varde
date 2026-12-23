/** Starlight's settings, after all of its plugins have changed them. */
declare module "virtual:starlight/user-config" {
  const config: { pagefind: false | object };
  export default config;
}
