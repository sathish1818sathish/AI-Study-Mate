const config = {
  appId: 'com.aistudymate.app',
  appName: 'AI StudyMate',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1800,
      backgroundColor: '#0284c7',
      showSpinner: false,
    },
  },
};

export default config;
