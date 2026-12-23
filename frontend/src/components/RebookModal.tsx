import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { createIdempotencyKey, fetchTrips, rebookTicket } from "../api";
import { formatCents } from "../types";
import type { RebookTicketResponse, Ticket, Trip } from "../types";

interface RebookModalProps 
{
	ticket: Ticket;
	accessToken: string;
	onClose: () => void;
	onRebooked: (result: RebookTicketResponse) => void;
}

export function RebookModal({
	ticket,
	accessToken,
	onClose,
	onRebooked,
}: RebookModalProps) 
{
	const [allTrips, setAllTrips] = useState<Trip[]>([ticket.trip]);
	const [newTripId, setNewTripId] = useState(String(ticket.trip.id));
	const [newSeatNumber, setNewSeatNumber] = useState(
		String(ticket.seat_number === 1 ? 2 : 1)
	);
	const [idempotencyKey, setIdempotencyKey] = useState(() => createIdempotencyKey());
	const [error, setError] = useState<string | null>(null);
	const [submitting, setSubmitting] = useState(false);

	// Always load the full unfiltered trip list so passengers can rebook to any route
	useEffect(() => 
	{
		fetchTrips({ origin: "", destination: "", date: "" })
			.then((data) => {
				if (data.length > 0) {
					setAllTrips(data);
					// Departed trips are not listed, so preselect one that is
					if (!data.some((t) => t.id === ticket.trip.id)) {
						handleTripChange(String(data[0].id));
					}
				}
			})
			.catch(() => {
				// Keep current ticket's trip available as fallback
			});
	}, [ticket.trip.id]);

	const targetTrip = allTrips.find((t) => t.id === Number(newTripId)) ?? ticket.trip;
	const fareDiffCents = targetTrip.price_cents - ticket.price_paid_cents;

	function handleTripChange(value: string) 
	{
		setNewTripId(value);
		setIdempotencyKey(createIdempotencyKey());
		setError(null);
	}

	function handleSeatChange(value: string) 
	{
		setNewSeatNumber(value);
		setIdempotencyKey(createIdempotencyKey());
		setError(null);
	}

	async function handleSubmit(event: FormEvent) 
	{
		event.preventDefault();
		setError(null);
		setSubmitting(true);

		try {
			const result = await rebookTicket(
				accessToken,
				ticket.id,
				{
					new_trip_id: Number(newTripId),
					new_seat_number: Number(newSeatNumber),
				},
				idempotencyKey
			);
			onRebooked(result);
		} catch (err) {
			const message = err instanceof Error ? err.message : "Rebooking failed.";
			setError(message);
		} finally {
			setSubmitting(false);
		}
	}

	return (
		<div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
			<div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
				<div className="flex items-start justify-between gap-2">
					<div>
						<h3 className="text-lg font-semibold text-slate-900">
							Rebook {ticket.pnr_code}
						</h3>
						<p className="text-sm text-slate-600">
							Current: {ticket.trip.origin} &rarr; {ticket.trip.destination} (Seat {ticket.seat_number})
						</p>
						<p className="text-xs text-slate-500">
							Original fare: {formatCents(ticket.price_paid_cents)}
						</p>
					</div>
					<button
						type="button"
						onClick={onClose}
						className="rounded px-2 py-1 text-sm text-slate-400 hover:bg-slate-100 hover:text-slate-700"
					>
						&times;
					</button>
				</div>

				<form onSubmit={handleSubmit} className="mt-5 space-y-4">
					<div>
						<label className="mb-1 block text-xs font-medium text-slate-700">
							New Trip
						</label>
						<select
							value={newTripId}
							onChange={(e) => handleTripChange(e.target.value)}
							className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
						>
							{allTrips.map((trip) => (
								<option key={trip.id} value={trip.id}>
									{trip.origin} &rarr; {trip.destination} ({formatCents(trip.price_cents)}) &bull; {trip.available_seats} left
								</option>
							))}
						</select>
					</div>

					<div>
						<label className="mb-1 block text-xs font-medium text-slate-700">
							New Seat Number (1 &ndash; {targetTrip.total_seats})
						</label>
						<input
							type="number"
							required
							min={1}
							max={targetTrip.total_seats}
							value={newSeatNumber}
							onChange={(e) => handleSeatChange(e.target.value)}
							className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
						/>
					</div>

					<div className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm">
						<div className="flex justify-between text-slate-600">
							<span>Original ticket fare</span>
							<span>{formatCents(ticket.price_paid_cents)}</span>
						</div>
						<div className="flex justify-between text-slate-600">
							<span>New trip fare</span>
							<span>{formatCents(targetTrip.price_cents)}</span>
						</div>
						<div className="flex justify-between border-t border-slate-200 pt-1.5 font-semibold">
							{fareDiffCents > 0 ? (
								<>
									<span className="text-amber-800">Additional charge due</span>
									<span className="text-amber-800">{formatCents(fareDiffCents)}</span>
								</>
							) : fareDiffCents < 0 ? (
								<>
									<span className="text-emerald-700">Change voucher issued</span>
									<span className="text-emerald-700">{formatCents(Math.abs(fareDiffCents))}</span>
								</>
							) : (
								<>
									<span className="text-slate-900">Even exchange</span>
									<span className="text-slate-900">$0.00</span>
								</>
							)}
						</div>
					</div>

					{error && (
						<p className="rounded-lg bg-red-50 p-2.5 text-sm font-medium text-red-700">
							{error}
						</p>
					)}

					<div className="flex justify-end gap-2 pt-2">
						<button
							type="button"
							onClick={onClose}
							className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
						>
							Cancel
						</button>
						<button
							type="submit"
							disabled={submitting}
							className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
						>
							{submitting ? "Rebooking..." : "Confirm Rebook"}
						</button>
					</div>
				</form>
			</div>
		</div>
	);
}