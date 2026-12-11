import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { fetchCurrentUser, fetchTrips } from "./api";
import { AuthPanel } from "./components/AuthPanel";
import { formatCents } from "./types";
import type { Trip, TripFilters, User } from "./types";

const TOKEN_STORAGE_KEY = "routeledger_access_token";

function App() 
{
	const [user, setUser] = useState<User | null>(null);
	const [trips, setTrips] = useState<Trip[]>([]);
	const [loadingTrips, setLoadingTrips] = useState(true);
	const [tripError, setTripError] = useState<string | null>(null);

	const [filters, setFilters] = useState<TripFilters>({
		origin: "",
		destination: "",
		date: "",
	});

	async function loadTrips(activeFilters: TripFilters) 
	{
		setLoadingTrips(true);
		setTripError(null);

		try {
			const data = await fetchTrips(activeFilters);
			setTrips(data);
		} catch (err) {
			const message = err instanceof Error ? err.message : "Failed to load trips.";
			setTripError(message);
		} finally {
			setLoadingTrips(false);
		}
	}

	// Restore user session on page reload if a valid JWT exists
	useEffect(() => 
	{
		const savedToken = localStorage.getItem(TOKEN_STORAGE_KEY);
		if (!savedToken) {
			return;
		}

		fetchCurrentUser(savedToken)
			.then((currentUser) => setUser(currentUser))
			.catch(() => {
				localStorage.removeItem(TOKEN_STORAGE_KEY);
				setUser(null);
			});
	}, []);

	// Initial load of seeded trips
	useEffect(() => 
	{
		loadTrips({ origin: "", destination: "", date: "" });
	}, []);

	function handleAuthSuccess(loggedInUser: User, accessToken: string) 
	{
		localStorage.setItem(TOKEN_STORAGE_KEY, accessToken);
		setUser(loggedInUser);
	}

	function handleLogout() 
	{
		localStorage.removeItem(TOKEN_STORAGE_KEY);
		setUser(null);
	}

	function handleSearchSubmit(event: FormEvent) 
	{
		event.preventDefault();
		loadTrips(filters);
	}

	function handleClearFilters() 
	{
		const emptyFilters: TripFilters = { origin: "", destination: "", date: "" };
		setFilters(emptyFilters);
		loadTrips(emptyFilters);  // Pass emptyFilters directly since setFilters updates asynchronously
	}

	return (
		<div className="min-h-screen bg-slate-50 text-slate-900">
			<header className="border-b border-slate-200 bg-white">
				<div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
					<div>
						<h1 className="text-xl font-bold tracking-tight text-slate-900">RouteLedger</h1>
						<p className="text-xs text-slate-500">Transit Ticketing &amp; Voucher Operations</p>
					</div>

					{user && (
						<div className="flex items-center gap-3">
							<span className="text-sm text-slate-700">{user.email}</span>
							<span
								className={
									user.role === "AGENT"
										? "rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800"
										: "rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-800"
								}
							>
								{user.role}
							</span>
							<button
								type="button"
								onClick={handleLogout}
								className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
							>
								Sign Out
							</button>
						</div>
					)}
				</div>
			</header>

			<main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
				{!user && <AuthPanel onAuthSuccess={handleAuthSuccess} />}

				<section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
					<h2 className="mb-4 text-lg font-semibold">Search Trips</h2>
					<form onSubmit={handleSearchSubmit} className="grid gap-3 sm:grid-cols-4">
						<input
							type="text"
							placeholder="Origin (e.g. Dallas)"
							value={filters.origin}
							onChange={(e) => setFilters({ ...filters, origin: e.target.value })}
							className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
						/>
						<input
							type="text"
							placeholder="Destination (e.g. Boston)"
							value={filters.destination}
							onChange={(e) => setFilters({ ...filters, destination: e.target.value })}
							className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
						/>
						<input
							type="date"
							value={filters.date}
							onChange={(e) => setFilters({ ...filters, date: e.target.value })}
							className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
						/>
						<div className="flex gap-2">
							<button
								type="submit"
								className="flex-1 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
							>
								Search Routes
							</button>
							<button
								type="button"
								onClick={handleClearFilters}
								className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
							>
								Clear
							</button>
						</div>
					</form>
				</section>

				<section className="space-y-3">
					<div className="flex items-center justify-between">
						<h2 className="text-lg font-semibold">Available Trips ({trips.length})</h2>
					</div>

					{tripError && (
						<p className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-700">{tripError}</p>
					)}

					{loadingTrips ? (
						<p className="text-sm text-slate-500">Loading trips...</p>
					) : trips.length === 0 ? (
						<p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
							No trips matched your search filters.
						</p>
					) : (
						<div className="grid gap-4 sm:grid-cols-2">
							{trips.map((trip) => (
								<article
									key={trip.id}
									className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
								>
									<div>
										<div className="flex items-start justify-between gap-2">
											<h3 className="font-semibold text-slate-900">
												{trip.origin} &rarr; {trip.destination}
											</h3>
											<span className="text-base font-bold text-slate-900">
												{formatCents(trip.price_cents)}
											</span>
										</div>
										<p className="mt-1 text-sm text-slate-500">
											Departs: {new Date(trip.departure_time).toLocaleString()}
										</p>
									</div>

									<div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
										<span className="text-xs font-medium text-slate-600">
											{trip.available_seats} / {trip.total_seats} seats available
										</span>
										<button
											type="button"
											disabled
											className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-400"
										>
											Book Seat (Slice 2)
										</button>
									</div>
								</article>
							))}
						</div>
					)}
				</section>
			</main>
		</div>
	);
}

export default App;