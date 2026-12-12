import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { fetchCurrentUser, fetchTickets, fetchTrips, fetchVouchers } from "./api";
import { AuthPanel } from "./components/AuthPanel";
import { BookingModal } from "./components/BookingModal";
import { formatCents } from "./types";
import type { Ticket, Trip, TripFilters, User, Voucher } from "./types";

const TOKEN_STORAGE_KEY = "routeledger_access_token";

function App() 
{
	const [user, setUser] = useState<User | null>(null);
	const [accessToken, setAccessToken] = useState<string | null>(
		() => localStorage.getItem(TOKEN_STORAGE_KEY)
	);

	const [trips, setTrips] = useState<Trip[]>([]);
	const [loadingTrips, setLoadingTrips] = useState(true);
	const [tripError, setTripError] = useState<string | null>(null);

	const [tickets, setTickets] = useState<Ticket[]>([]);
	const [vouchers, setVouchers] = useState<Voucher[]>([]);
	const [selectedTrip, setSelectedTrip] = useState<Trip | null>(null);
	const [bookingNotice, setBookingNotice] = useState<string | null>(null);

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

	async function loadAccountData(token: string) 
	{
		try {
			const [ticketList, voucherList] = await Promise.all([
				fetchTickets(token),
				fetchVouchers(token),
			]);
			setTickets(ticketList);
			setVouchers(voucherList);
		} catch {
			// Ignore transient account load errors; auth check handles invalid tokens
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
			.then((currentUser) => {
				setUser(currentUser);
				setAccessToken(savedToken);
				loadAccountData(savedToken);
			})
			.catch(() => {
				localStorage.removeItem(TOKEN_STORAGE_KEY);
				setUser(null);
				setAccessToken(null);
			});
	}, []);

	// Initial load of seeded trips
	useEffect(() => 
	{
		loadTrips({ origin: "", destination: "", date: "" });
	}, []);

	function handleAuthSuccess(loggedInUser: User, token: string) 
	{
		localStorage.setItem(TOKEN_STORAGE_KEY, token);
		setUser(loggedInUser);
		setAccessToken(token);
		setBookingNotice(null);
		loadAccountData(token);
	}

	function handleLogout() 
	{
		localStorage.removeItem(TOKEN_STORAGE_KEY);
		setUser(null);
		setAccessToken(null);
		setTickets([]);
		setVouchers([]);
		setSelectedTrip(null);
		setBookingNotice(null);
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
		loadTrips(emptyFilters);
	}

	function handleBookingComplete(newTicket: Ticket) 
	{
		setSelectedTrip(null);
		setBookingNotice(
			`Booked ${newTicket.pnr_code} (Seat ${newTicket.seat_number}) — Voucher applied: ${formatCents(newTicket.voucher_applied_cents)}, Cash paid: ${formatCents(newTicket.cash_paid_cents)}.`
		);
		loadTrips(filters);
		if (accessToken) {
			loadAccountData(accessToken);
		}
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

				{bookingNotice && (
					<div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
						<span>{bookingNotice}</span>
						<button
							type="button"
							onClick={() => setBookingNotice(null)}
							className="text-xs font-semibold text-emerald-700 hover:underline"
						>
							Dismiss
						</button>
					</div>
				)}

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
											disabled={!user || trip.available_seats <= 0}
											onClick={() => setSelectedTrip(trip)}
											className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
										>
											{!user
												? "Sign in to Book"
												: trip.available_seats <= 0
													? "Sold Out"
													: "Book Seat"}
										</button>
									</div>
								</article>
							))}
						</div>
					)}
				</section>

				{user && (
					<div className="grid gap-6 lg:grid-cols-3">
						<section className="space-y-3 lg:col-span-2">
							<h2 className="text-lg font-semibold">
								{user.role === "AGENT" ? "All Tickets" : "My Tickets"} ({tickets.length})
							</h2>

							{tickets.length === 0 ? (
								<p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
									No tickets booked yet.
								</p>
							) : (
								<div className="space-y-3">
									{tickets.map((ticket) => (
										<article
											key={ticket.id}
											className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
										>
											<div className="flex flex-wrap items-center justify-between gap-2">
												<div className="flex items-center gap-2">
													<span className="font-mono text-sm font-bold text-slate-900">
														{ticket.pnr_code}
													</span>
													<span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
														{ticket.status}
													</span>
												</div>
												<span className="text-xs text-slate-500">
													Seat {ticket.seat_number}
												</span>
											</div>
											<p className="mt-1 text-sm font-medium text-slate-800">
												{ticket.trip.origin} &rarr; {ticket.trip.destination}
											</p>
											<div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
												<span>Fare: {formatCents(ticket.price_paid_cents)}</span>
												<span>Voucher: {formatCents(ticket.voucher_applied_cents)}</span>
												<span>Cash: {formatCents(ticket.cash_paid_cents)}</span>
												{user.role === "AGENT" && <span>Passenger: {ticket.passenger_email}</span>}
											</div>
										</article>
									))}
								</div>
							)}
						</section>

						<section className="space-y-3">
							<h2 className="text-lg font-semibold">
								{user.role === "AGENT" ? "All Vouchers" : "Voucher Wallet"} ({vouchers.length})
							</h2>

							{vouchers.length === 0 ? (
								<p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
									No vouchers available.
								</p>
							) : (
								<div className="space-y-3">
									{vouchers.map((voucher) => (
										<article
											key={voucher.id}
											className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
										>
											<div className="flex items-center justify-between">
												<span className="font-mono text-sm font-bold text-slate-900">
													{voucher.code}
												</span>
												<span
													className={
														voucher.status === "ACTIVE"
															? "rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800"
															: "rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600"
													}
												>
													{voucher.status}
												</span>
											</div>
											<p className="mt-2 text-lg font-bold text-slate-900">
												{formatCents(voucher.remaining_amount_cents)}{" "}
												<span className="text-xs font-normal text-slate-500">
													/ {formatCents(voucher.initial_amount_cents)}
												</span>
											</p>
											<p className="mt-1 text-xs text-slate-500">
												Expires: {new Date(voucher.expires_at).toLocaleDateString()}
											</p>
										</article>
									))}
								</div>
							)}
						</section>
					</div>
				)}
			</main>

			{selectedTrip && accessToken && (
				<BookingModal
					trip={selectedTrip}
					vouchers={vouchers}
					accessToken={accessToken}
					onClose={() => setSelectedTrip(null)}
					onBooked={handleBookingComplete}
				/>
			)}
		</div>
	);
}

export default App;