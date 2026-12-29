const diagnosticSourceMaps = process.env.DXB_DIAGNOSTIC_SOURCEMAPS === "true";

module.exports = {
  reactStrictMode: true,
  productionBrowserSourceMaps: diagnosticSourceMaps
};
