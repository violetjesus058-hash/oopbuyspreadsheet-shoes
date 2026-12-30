import Layout from "./Layout.vue";
import HomePage from "./HomePage.vue";
import StyleCatalogPreview from "./StyleCatalogPreview.vue";
import ShoeProductDetail from "./ShoeProductDetail.vue";
import ReleaseUpdates from "./ReleaseUpdates.vue";
import "./custom.css";

export default {
  Layout,
  enhanceApp({ app, router }) {
    const previousAfterRoute = router.onAfterRouteChanged;
    router.onAfterRouteChanged = async (to) => {
      await previousAfterRoute?.(to);
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('footwear:route-change'));
    };
    app.component("HomePage", HomePage);
    app.component("StyleCatalogPreview", StyleCatalogPreview);
    app.component("ShoeProductDetail", ShoeProductDetail);
    app.component("ReleaseUpdates", ReleaseUpdates);
  },
};
