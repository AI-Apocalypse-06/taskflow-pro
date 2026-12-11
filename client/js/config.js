const ENV_CONFIG = {
  development: {
    API_BASE_URL: "http://localhost:5001/api",
    USE_LOCAL_MOCK_FALLBACK: false,
  },
  production: {
    API_BASE_URL: "https://taskflow-verce.vercel.app/api",
    USE_LOCAL_MOCK_FALLBACK: false,
  },
};

const isLocalhost =
  window.location.hostname === "localhost" ||
  window.location.hostname === "127.0.0.1" ||
  window.location.protocol === "file:";
const isPrivateNetworkHost =
  /^(10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})$/.test(window.location.hostname);

const ACTIVE_ENV = isLocalhost || isPrivateNetworkHost ? "development" : "production";
const configuredProductionApiBaseUrl =
  document.querySelector('meta[name="taskflow-api-base-url"]')?.content;
const developmentApiHost = window.location.hostname || "localhost";
const developmentApiProtocol = window.location.protocol === "https:" ? "https" : "http";
const productionApiBaseUrl = /^https?:\/\//i.test(configuredProductionApiBaseUrl || "")
  ? configuredProductionApiBaseUrl
  : ENV_CONFIG.production.API_BASE_URL;

window.APP_CONFIG = {
  ENV: ACTIVE_ENV,
  ...ENV_CONFIG[ACTIVE_ENV],
  ...(ACTIVE_ENV === "development"
    ? { API_BASE_URL: `${developmentApiProtocol}://${developmentApiHost}:5001/api` }
    : { API_BASE_URL: productionApiBaseUrl }),
  TOKEN_KEY: "taskflow_firebase_id_token",
  USER_KEY: "taskflow_user",
  DEMO_KEY: "taskflow_demo_mode",
  MOCK_TASKS_KEY: "taskflow_mock_tasks",
  FIREBASE: {
    apiKey: "AIzaSyCowWWyEwqn40yPkw9sQfSiUWx-ng4YFAQ",
    authDomain: "taskflow-pro-40a4c.firebaseapp.com",
    projectId: "taskflow-pro-40a4c",
    storageBucket: "taskflow-pro-40a4c.firebasestorage.app",
    messagingSenderId: "412272492171",
    appId: "1:412272492171:web:53cf3665cf7b86063cde8e",
  },
};
