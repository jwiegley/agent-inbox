// The mount. The Trusted Types policy and the wiring join it in later tasks.
import { render } from "preact";
import "./styles/base.css";

const app = document.getElementById("app");
if (app !== null) render(<main />, app);
