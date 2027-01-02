const DASHBOARD = 'https://dashboard.glaciersocials.com';
/** Signing in for the first time starts a workspace. */
export const START = `${DASHBOARD}/auth/login`;

/** The links at the end of the homepage and the pricing page. */
export const COLUMNS = {
  Product: {
    Pricing: '/pricing',
    'Try the demo': DASHBOARD,
    'Sign in': START,
    Docs: 'https://docs.glaciersocials.com',
  },
  'Open source': {
    GitHub: 'https://github.com/Abhishek-More/glacier',
    'Host it yourself': 'https://docs.glaciersocials.com/self-host/install',
  },
  Help: {
    'Email us': 'mailto:admin@glaciersocials.com',
    'Delete your data': '/data-deletion',
  },
};
