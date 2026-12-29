import "@fontsource-variable/instrument-sans/wght.css";
import "@fontsource-variable/national-park/wght.css";
import "./styles.css";
import { createRoot } from "react-dom/client";
import { App } from "./ui/App.tsx";

createRoot(document.getElementById("root")!).render(<App />);
