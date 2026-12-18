import axios from 'axios';

const api = axios.create({
  baseURL: 'http://localhost:5000/api',
});

// Login session (see docs/api-security/README.md). The server returns a token at login; it is kept
// with the stored admin_user and sent with every request.
export const authHeader = () => {
  try {
    const token = JSON.parse(localStorage.getItem('admin_user'))?.token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
};

api.interceptors.request.use((config) => {
  Object.assign(config.headers, authHeader());
  return config;
});

// Session ended (app restarted, 8 hours idle, password reset): go back to the login screen.
// Wrong passwords on the login and reset forms also answer 401 and are left to those forms.
let redirecting = false;
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const url = error.config?.url || '';
    if (error.response?.status === 401 && !['/login', '/logout', '/auth/reset-password'].includes(url) && !redirecting) {
      redirecting = true;
      localStorage.removeItem('admin_user');
      window.location.hash = '#/login';
      window.location.reload();
    }
    return Promise.reject(error);
  }
);

export default api;
