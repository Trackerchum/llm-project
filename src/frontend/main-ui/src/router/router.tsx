import { createBrowserRouter } from "react-router-dom";
import Layout, { RouteHandle } from "../components/layout";
import HomePage from "../pages/homePage";
import ChatPage from "../pages/chatPage";
import MCPTestPage from "../pages/mcpTestPage";
import AccountPage from "../pages/accountPage";
import LoginPage from "../pages/loginPage";
import RegisterPage from "../pages/registerPage";
import ErrorPage from "../pages/errorPage";

const fullBleed: RouteHandle = { fullBleed: true };

const router = createBrowserRouter([
	{
		path: "/",
		element: <Layout />,
		// Only if the layout itself fails: a page that fails is caught below, inside the layout.
		errorElement: <ErrorPage />,
		children: [
			{
				errorElement: <ErrorPage />,
				children: [
					{ index: true, element: <HomePage /> },
					{ path: "chat", element: <ChatPage />, handle: fullBleed },
					{ path: "mcp", element: <MCPTestPage /> },
					{ path: "register", element: <RegisterPage /> },
					{ path: "login", element: <LoginPage /> },
					{ path: "account", element: <AccountPage /> },
					{ path: "*", element: <ErrorPage /> },
				],
			},
		],
	},
]);

export { router };
