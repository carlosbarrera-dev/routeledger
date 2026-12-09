import { useEffect, useState } from "react";

interface HealthResponse 
{
	status: "ok" | "error";
	db: "connected" | "disconnected";
}

function App() 
{
	const [health, setHealth] = useState<HealthResponse | null>(null);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => 
	{
		async function checkBackend() 
		{
			try {
				const apiUrl = import.meta.env.VITE_API_URL;
				const response = await fetch(`${apiUrl}/api/health/`);
				const data: HealthResponse = await response.json();

				if (!response.ok) {
					setError(`API returned status ${response.status} (DB: ${data.db})`);
					return;
				}

				setHealth(data);
			} catch {
				setError("Could not reach Django API.");
			}
		}

		checkBackend();
	}, []);

	return (
		<main style={{ fontFamily: "system-ui, sans-serif", padding: "2rem" }}>
			<h1>RouteLedger</h1>
			<p>System Health Check</p>

			{error && <p style={{ color: "crimson" }}>{error}</p>}

			{health && (
				<div>
					<p>API Status: <strong>{health.status}</strong></p>
					<p>PostgreSQL: <strong>{health.db}</strong></p>
				</div>
			)}

			{!health && !error && <p>Checking backend connection...</p>}
		</main>
	);
}

export default App;