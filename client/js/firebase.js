if (!window.firebase) {
  throw new Error("Firebase SDK failed to load.");
}

const firebaseApp = window.firebase.initializeApp(window.APP_CONFIG.FIREBASE);
window.firebaseApp = firebaseApp;
window.firebaseAuth = window.firebase.auth(firebaseApp);
window.firebaseAuth.useDeviceLanguage();
