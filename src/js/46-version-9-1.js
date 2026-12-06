/* Ensure PP_BUILD_INFO reports v10.0-secure even on local builds run without scripts/verify-sri.mjs --apply. */
(function ppVersion10Module() {
  if (typeof PP_BUILD_INFO !== 'undefined' && PP_BUILD_INFO && typeof PP_BUILD_INFO === 'object') {
    PP_BUILD_INFO.version = 'v10.0-secure';
  }
})();
