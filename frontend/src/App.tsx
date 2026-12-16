import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
	cancelTicketToVoucher,
	createIdempotencyKey,
	fetchCurrentUser,
	fetchSupportCases,
	fetchTickets,
	fetchTrips,
	fetchVouchers,
} from "./api";
import { AuditLogPanel } from "./components/AuditLogPanel";
import { AuthPanel } from "./components/AuthPanel";
import { BookingModal } from "./components/BookingModal";
import { RebookModal } from "./components/RebookModal";
import { SupportPanel } from "./components/SupportPanel";
import { formatCents } from "./types";
import type {
	RebookTicketResponse,
	SupportCase,
	Ticket,
	TicketStatus,
	Trip,
	TripFilters,
	User,
	Voucher,
} from "./types";

const TOKEN_STORAGE_KEY = "routeledger_access_token";

type AppTab = "bookings" | "support" | "audit";

function getTicketStatusClasses(status: TicketStatus): string 
{
	if (status === "ACTIVE") {
		return "rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800";
	}

	if (status === "REBOOKED") {
		return "rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-800";
	}

	return "rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800";
}

function App() 
{
	const [user, setUser] = useState<User | null>(null);
	const [accessToken, setAccessToken] = useState<string | null>(
		() => localStorage.getItem(TOKEN_STORAGE_KEY)
	);
	const [activeTab, setActiveTab] = useState<AppTab>("bookings");

	const [trips, setTrips] = useState<Trip[]>([]);
	const [loadingTrips, setLoadingTrips] = useState(true);
	const [tripError, setTripError] = useState<string | null>(null);

	const [tickets, setTickets] = useState<Ticket[]>([]);
	const [vouchers, setVouchers] = useState<Voucher[]>([]);
	const [supportCases, setSupportCases] = useState<SupportCase[]>([]);
	const [selectedTrip, setSelectedTrip] = useState<Trip | null>(null);
	const [rebookingTicket, setRebookingTicket] = useState<Ticket | null>(null);

	const [confirmCancelId, setConfirmCancelId] = useState<number | null>(null);
	const [cancellingId, setCancellingId] = useState<number | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	const [actionError, setActionError] = useState<string | null>(null);

	// Reuse the same Idempotency-Key per ticket cancellation attempt to guard against retries
	const cancelKeysRef = useRef<Record<number, string>>({});

	const [filters, setFilters] = useState<TripFilters>({
		origin: "",
		destination: "",
		date: "",
	});

	const breachedCaseCount = supportCases.filter((c) => c.is_sla_breached).length;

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
			const [ticketList, voucherList, caseList] = await Promise.all([
				fetchTickets(token),
				fetchVouchers(token),
				fetchSupportCases(token),
			]);
			setTickets(ticketList);
			setVouchers(voucherList);
			setSupportCases(caseList);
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
		setActiveTab("bookings");
		setNotice(null);
		setActionError(null);
		loadAccountData(token);
	}

	function handleLogout() 
	{
		localStorage.removeItem(TOKEN_STORAGE_KEY);
		setUser(null);
		setAccessToken(null);
		setActiveTab("bookings");
		setTickets([]);
		setVouchers([]);
		setSupportCases([]);
		setSelectedTrip(null);
		setRebookingTicket(null);
		setConfirmCancelId(null);
		setNotice(null);
		setActionError(null);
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
		setActionError(null);
		setNotice(
			`Booked ${newTicket.pnr_code} (Seat ${newTicket.seat_number}) — Voucher applied: ${formatCents(newTicket.voucher_applied_cents)}, Cash paid: ${formatCents(newTicket.cash_paid_cents)}.`
		);
		loadTrips(filters);
		if (accessToken) {
			loadAccountData(accessToken);
		}
	}

	function handleRebookComplete(result: RebookTicketResponse) 
	{
		setRebookingTicket(null);
		setActionError(null);

		let fareSummary = "Even exchange ($0.00 difference).";
		if (result.additional_charge_cents > 0) {
			fareSummary = `Additional charge collected: ${formatCents(result.additional_charge_cents)}.`;
		} else if (result.change_voucher) {
			fareSummary = `Change voucher ${result.change_voucher.code} issued for ${formatCents(result.change_voucher.initial_amount_cents)}.`;
		}

		setNotice(
			`Rebooked ${result.old_ticket.pnr_code} -> ${result.new_ticket.pnr_code} (Seat ${result.new_ticket.seat_number}). ${fareSummary}`
		);
		loadTrips(filters);
		if (accessToken) {
			loadAccountData(accessToken);
		}
	}

	async function handleConfirmCancelToVoucher(ticket: Ticket) 
	{
		if (!accessToken) {
			return;
		}

		if (!cancelKeysRef.current[ticket.id]) {
			cancelKeysRef.current[ticket.id] = createIdempotencyKey();
		}

		setCancellingId(ticket.id);
		setActionError(null);

		try {
			const result = await cancelTicketToVoucher(
				accessToken,
				ticket.id,
				cancelKeysRef.current[ticket.id]
			);
			delete cancelKeysRef.current[ticket.id];
			setConfirmCancelId(null);
			setNotice(
				`Cancelled ${result.ticket.pnr_code} and issued voucher ${result.voucher.code} for ${formatCents(result.voucher.initial_amount_cents)}.`
			);
			loadTrips(filters);
			loadAccountData(accessToken);
		} catch (err) {
			const message = err instanceof Error ? err.message : "Cancellation failed.";
			setActionError(message);
		} finally {
			setCancellingId(null);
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

				{user && (
					<nav className="mx-auto flex max-w-5xl gap-2 px-4">
						<button
							type="button"
							onClick={() => setActiveTab("bookings")}
							className={
								activeTab === "bookings"
									? "border-b-2 border-blue-600 px-3 py-2.5 text-sm font-semibold text-blue-600"
									: "border-b-2 border-transparent px-3 py-2.5 text-sm font-medium text-slate-600 hover:text-slate-900"
							}
						>
							Trips &amp; Bookings
						</button>

						<button
							type="button"
							onClick={() => setActiveTab("support")}
							className={
								activeTab === "support"
									? "flex items-center gap-2 border-b-2 border-blue-600 px-3 py-2.5 text-sm font-semibold text-blue-600"
									: "flex items-center gap-2 border-b-2 border-transparent px-3 py-2.5 text-sm font-medium text-slate-600 hover:text-slate-900"
							}
						>
							<span>{user.role === "AGENT" ? "SLA Support Console" : "Support Desk"}</span>
							{breachedCaseCount > 0 && (
								<span className="rounded-full bg-red-600 px-1.5 py-0.5 text-[11px] font-bold text-white">
									{breachedCaseCount}
								</span>
							)}
						</button>

						{user.role === "AGENT" && (
							<button
								type="button"
								onClick={() => setActiveTab("audit")}
								className={
									activeTab === "audit"
										? "border-b-2 border-blue-600 px-3 py-2.5 text-sm font-semibold text-blue-600"
										: "border-b-2 border-transparent px-3 py-2.5 text-sm font-medium text-slate-600 hover:text-slate-900"
								}
							>
								Audit Trail
							</button>
						)}
					</nav>
				)}
			</header>

			<main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
				{!user && <AuthPanel onAuthSuccess={handleAuthSuccess} />}

				{(!user || activeTab === "bookings") && (
					<>
						{notice && (
							<div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
								<span>{notice}</span>
								<button
									type="button"
									onClick={() => setNotice(null)}
									className="text-xs font-semibold text-emerald-700 hover:underline"
								>
									Dismiss
								</button>
							</div>
						)}

						{actionError && (
							<div className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
								<span>{actionError}</span>
								<button
									type="button"
									onClick={() => setActionError(null)}
									className="text-xs font-semibold text-red-700 hover:underline"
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
															<span className={getTicketStatusClasses(ticket.status)}>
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

													{ticket.status === "ACTIVE" && (
														<div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
															<button
																type="button"
																onClick={() => {
																	setConfirmCancelId(null);
																	setRebookingTicket(ticket);
																}}
																className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100"
															>
																Rebook
															</button>

															{confirmCancelId === ticket.id ? (
																<div className="flex items-center gap-2">
																	<button
																		type="button"
																		disabled={cancellingId === ticket.id}
																		onClick={() => handleConfirmCancelToVoucher(ticket)}
																		className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-50"
																	>
																		{cancellingId === ticket.id
																			? "Refunding..."
																			: `Confirm ${formatCents(ticket.price_paid_cents)} Voucher`}
																	</button>
																	<button
																		type="button"
																		disabled={cancellingId === ticket.id}
																		onClick={() => setConfirmCancelId(null)}
																		className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
																	>
																		Keep Ticket
																	</button>
																</div>
															) : (
																<button
																	type="button"
																	onClick={() => setConfirmCancelId(ticket.id)}
																	className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100"
																>
																	Cancel to Voucher
																</button>
															)}
														</div>
													)}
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
													{voucher.source_pnr && (
														<p className="mt-1 text-xs text-slate-500">
															From ticket: {voucher.source_pnr}
														</p>
													)}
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
					</>
				)}

				{user && accessToken && activeTab === "support" && (
					<SupportPanel
						user={user}
						accessToken={accessToken}
						tickets={tickets}
						cases={supportCases}
						onRefresh={() => loadAccountData(accessToken)}
					/>
				)}

				{user && accessToken && user.role === "AGENT" && activeTab === "audit" && (
					<AuditLogPanel accessToken={accessToken} />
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

			{rebookingTicket && accessToken && (
				<RebookModal
					ticket={rebookingTicket}
					accessToken={accessToken}
					onClose={() => setRebookingTicket(null)}
					onRebooked={handleRebookComplete}
				/>
			)}
		</div>
	);
}

export default App;