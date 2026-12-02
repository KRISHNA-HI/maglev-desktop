export const Platform = {
  OS: 'web',
  select<T>(obj: { web?: T; default?: T }): T | undefined {
    return obj.web ?? obj.default;
  },
};

export const AppState = {
  currentState: 'active',
  addEventListener(_type: string, _fn: (state: string) => void) {
    return { remove() {} };
  },
};

export default { Platform, AppState };
