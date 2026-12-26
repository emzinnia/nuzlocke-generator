import * as React from "react";
import { injectGlobal } from "emotion";
import { createRoot } from "react-dom/client";
import { Analytics } from "@vercel/analytics/react";

import "@blueprintjs/icons/lib/css/blueprint-icons.css";
import "@blueprintjs/core/lib/css/blueprint.css";
import "@blueprintjs/table/lib/css/table.css";
import "@blueprintjs/select/lib/css/blueprint-select.css";
// import 'tailwindcss/dist/base.min.css';
// import 'tailwindcss/dist/components.min.css';
// import 'tailwindcss/dist/utilities.min.css';
import "normalize.css/normalize.css";

import { isLocal } from "utils";
import { ErrorBoundary } from "components";
import { AppToasterHost } from "components/Common/Shared/appToaster";
import { RUN_LINK_PREFIX } from "utils/runLink";

(window as unknown as Window & { global: Window }).global = window;

// @TODO: add back Buffer/Path
// // @ts-ignore
// window.Buffer = window.Buffer || require('buffer').Buffer;
// // @ts-ignore
// window.path = window.path || require('path').path;

async function getRollbar() {
    const { default: Rollbar } = await import("rollbar");

    const rollbarConfig = new Rollbar({
        accessToken: "357eab6297524e6facb1c48b0403d869",
        captureUncaught: true,
        payload: {
            environment: "production",
        },
        autoInstrument: {
            network: false,
            log: false,
            dom: true,
            navigation: false,
            connectivity: true,
        },
        maxItems: 20,
        captureIp: false,
        enabled: isLocal() ? false : true,
    });

    Rollbar.init(rollbarConfig as unknown as Parameters<typeof Rollbar.init>[0]);
}

const App = React.lazy(() =>
    import("components/Layout/App").then((res) => ({ default: res.App })),
);
const SharedRun = React.lazy(() => import("components/Features/SharedRun"));

const getRunHash = () =>
    window.location.hash.startsWith(RUN_LINK_PREFIX) ? window.location.hash : "";

function AppRoute() {
    const [hash, setHash] = React.useState(getRunHash);
    React.useEffect(() => {
        const onChange = () => {
            const next = getRunHash();
            // Commit a pending field edit before the editor unmounts.
            if (next && document.activeElement instanceof HTMLElement) {
                document.activeElement.blur();
            }
            setHash(next);
        };
        window.addEventListener("hashchange", onChange);
        return () => window.removeEventListener("hashchange", onChange);
    }, []);

    if (hash) {
        const close = () => {
            const { pathname, search } = window.location;
            window.history.replaceState(window.history.state, "", pathname + search);
            setHash("");
        };
        return <SharedRun key={hash} hash={hash} onClose={close} />;
    }
    return <><App /><Analytics /></>;
}

if (!getRunHash()) {
    getRollbar().catch((err) => console.error("Failed to init Rollbar:", err));
}

void injectGlobal`
    *,
    *::before,
    *::after {
        box-sizing: border-box;
    }

    a {
        text-decoration: none;
    }

    body {
        background: #fff;
        font-family: 'Arial';
    }

    .app {
        display: flex;
        height: 100vh;
        min-width: 100%;
        overflow-y: hidden;
    }

    .opacity-medium {
        opacity: 0.5;
    }

    .flex { display: flex; }
    .p-6 { padding: 6rem; }
    .center-text { text-align: center; }
    .font-bold { font-weight: bold; }
    .items-center { align-items: center; }
    .content-center { align-content: center; }
    .justify-between { justify-content: space-between; }
    .m-1 { margin: 0.25rem; }
    .mb-2 { margin-bottom: 0.5rem; }
    .cursor-pointer { cursor: pointer; }
    .inline-flex { display: inline-flex !important; }
    .full-width { width: 100%; }
`;

const mountNode = document.getElementById("app");

async function createRender() {
    const { Provider } = await import("store/reactZustand");

    const { DndProvider } = await import("react-dnd");
    const { HTML5Backend } = await import("react-dnd-html5-backend");
    const { store } = await import("./store");

    const ReduxProvider = Provider;

    if (!mountNode) {
        throw new Error("Failed to locate app mount node");
    }

    const root = createRoot(mountNode);

    root.render(
        <ReduxProvider store={store}>
            <AppToasterHost />
            <DndProvider backend={HTML5Backend}>
                <ErrorBoundary>
                    <React.Suspense fallback={"Loading App..."}>
                        <AppRoute />
                    </React.Suspense>
                </ErrorBoundary>
            </DndProvider>
        </ReduxProvider>,
    );
}

createRender().catch((err) => {
    console.error("Failed to create render:", err);
    document.body.innerHTML = `<div style="color: red; padding: 20px;"><h1>Failed to start app</h1><pre>${err.message}\n${err.stack}</pre></div>`;
});
