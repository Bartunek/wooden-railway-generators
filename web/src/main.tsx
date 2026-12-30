import "@fontsource-variable/instrument-sans/wght.css";
import "@fontsource-variable/national-park/wght.css";
import "./styles.css";
import { Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./ui/App.tsx";

/** Last resort: the layout is saved, so a reload brings it back. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="blocked">
        <div className="sheet" role="alert">
          <h1>Something went wrong in the app</h1>
          <p>Your layout is saved in this browser. Reload the page to go on.</p>
          <button type="button" className="button primary" onClick={() => location.reload()}>Reload</button>
        </div>
      </main>
    );
  }
}

createRoot(document.getElementById("root")!).render(<Guard><App /></Guard>);
