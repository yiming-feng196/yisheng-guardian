// Local development defaults. Public releases should use a configured HTTPS domain.
module.exports = {
  enabled: true,
  // Offline fixtures are opt-in for source-level development only.
  allowDemo: false,
  forceLocal: false,
  revision: 'local-native-v1',
  devtoolsBaseUrl: 'http://127.0.0.1:8080',
  deviceBaseUrl: ''
};
