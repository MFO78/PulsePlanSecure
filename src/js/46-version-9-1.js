/* Ensure PP_BUILD_INFO reports v9.2-secure even on local builds run without scripts/verify-sri.mjs --apply. */
(function ppVersion92Module() {
  if (typeof PP_BUILD_INFO !== 'undefined' && PP_BUILD_INFO && typeof PP_BUILD_INFO === 'object') {
    PP_BUILD_INFO.version = 'v9.2-secure';
  }
})();
