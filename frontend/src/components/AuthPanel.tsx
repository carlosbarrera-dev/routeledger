import { useState } from "react";
import type { FormEvent } from "react";
import { loginUser, registerUser } from "../api";
import type { User } from "../types";

interface AuthPanelProps 
{
	onAuthSuccess: (user: User, accessToken: string) => void;
}

export function AuthPanel({ onAuthSuccess }: AuthPanelProps) 
{
	const [mode, setMode] = useState<"login" | "register">("login");
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [loading, setLoading] = useState(false);

	async function handleSubmit(event: FormEvent) 
	{
		event.preventDefault();
		setError(null);
		setLoading(true);

		try {
			if (mode === "register") {
				await registerUser(email, password);
			}

			// Immediately log in after registration to receive JWT tokens
			const loginData = await loginUser(email, password);
			onAuthSuccess(loginData.user, loginData.access);
		} catch (err) {
			const message = err instanceof Error ? err.message : "Authentication failed.";
			setError(message);
		} finally {
			setLoading(false);
		}
	}

	function fillDemoCredentials(demoEmail: string, demoPassword: string) 
	{
		setMode("login");
		setEmail(demoEmail);
		setPassword(demoPassword);
		setError(null);
	}

	return (
		<section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
			<div className="mb-4 flex items-center justify-between">
				<h2 className="text-lg font-semibold text-slate-900">
					{mode === "login" ? "Sign In" : "Create Passenger Account"}
				</h2>
				<button
					type="button"
					onClick={() => {
						setMode(mode === "login" ? "register" : "login");
						setError(null);
					}}
					className="text-sm font-medium text-blue-600 hover:underline"
				>
					{mode === "login" ? "Need an account? Register" : "Have an account? Sign in"}
				</button>
			</div>

			<form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-3">
				<input
					type="email"
					required
					placeholder="Email address"
					value={email}
					onChange={(e) => setEmail(e.target.value)}
					className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
				/>
				<input
					type="password"
					required
					minLength={8}
					placeholder="Password (min 8 chars)"
					value={password}
					onChange={(e) => setPassword(e.target.value)}
					className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
				/>
				<button
					type="submit"
					disabled={loading}
					className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
				>
					{loading ? "Working..." : mode === "login" ? "Sign In" : "Register"}
				</button>
			</form>

			{error && (
				<p className="mt-3 text-sm font-medium text-red-600">{error}</p>
			)}

			<div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500">
				<span>Quick demo fill:</span>
				<button
					type="button"
					onClick={() => fillDemoCredentials("passenger@routeledger.com", "PassengerPass123!")}
					className="rounded bg-slate-100 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-200"
				>
					Passenger Demo
				</button>
				<button
					type="button"
					onClick={() => fillDemoCredentials("agent@routeledger.com", "AgentPass123!")}
					className="rounded bg-amber-100 px-2.5 py-1 font-medium text-amber-800 hover:bg-amber-200"
				>
					Agent Demo
				</button>
			</div>
		</section>
	);
}