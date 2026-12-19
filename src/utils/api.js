const backendUrl = (
  import.meta.env.VITE_API_URL || 'https://api.bokhubapi.cc.cd'
).replace(/\/+$/, '');
const apiOrigin = import.meta.env.DEV ? '' : backendUrl;

export const API = `${apiOrigin}/api`;
