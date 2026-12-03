import Layout from "./Layout.vue";
import HomePage from "./HomePage.vue";
import "./custom.css";

export default {
  Layout,
  enhanceApp({ app }) {
    app.component("HomePage", HomePage);
  },
};
