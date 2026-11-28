export const Platform = {
  OS: 'ios',
  select: <T>(opts: { ios?: T; android?: T; default?: T }): T | undefined => opts.ios ?? opts.default,
};
export const Appearance = {
  getColorScheme: () => 'light',
};
export const AppState = {
  addEventListener: () => ({ remove: () => undefined }),
};
