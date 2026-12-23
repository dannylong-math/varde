/** Starlight's settings, after all of its plugins have changed them. */
declare module "virtual:starlight/user-config" {
  const config: { pagefind: false | object };
  export default config;
}

/** The component that the site has chosen for this. */
declare module "virtual:starlight/components/MobileMenuFooter" {
  const MobileMenuFooter: (props: object) => unknown;
  export default MobileMenuFooter;
}
