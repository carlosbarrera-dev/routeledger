import { useState } from "react";
import type { FormEvent } from "react";
import { bookTicket } from "../api";
import { formatCents } from "../types";
import type { Ticket, Trip, Voucher } from "../types";

interface BookingModalProps 
{
	trip: Trip;
	vouchers: Voucher[];
	accessToken: string;
	onClose: () => void;
	onBooked: (ticket: Ticket) => void;
}

export function BookingModal({
	trip,
	vouchers,
	accessToken,
	onClose,
	onBooked,
}: BookingModalProps) 
{
	const [seatNumber, setSeatNumber] = useState("1");
	const [voucherCode, setVoucherCode] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [submitting, setSubmitting] = useState(false);

	const activeVouchers = vouchers.filter(
		(v) => v.status === "ACTIVE" && v.remaining_amount_cents > 0
	);

	// Preview voucher credit when typed code matches one of the user's active vouchers
	const matchedVoucher = activeVouchers.find(
		(v) => v.code.toUpperCase() === voucherCode.trim().toUpperCase()
	);
	const previewVoucherCents = matchedVoucher
		? Math.min(matchedVoucher.remaining_amount_cents, trip.price_cents)
		: 0;
	const previewCashCents = trip.price_cents - previewVoucherCents;

	async function handleSubmit(event: FormEvent) 
	{
		event.preventDefault();
		setError(null);
		setSubmitting(true);

		try {
			const ticket = await bookTicket(accessToken, {
				trip_id: trip.id,
				seat_number: Number(seatNumber),
				voucher_code: voucherCode.trim() || undefined,
			});
			onBooked(ticket);
		} catch (err) {
			const message = err instanceof Error ? err.message : "Booking failed.";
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
						<h3 className="text-lg font-semibold text-slate-900">Book Seat</h3>
						<p className="text-sm text-slate-600">
							{trip.origin} &rarr; {trip.destination}
						</p>
						<p className="text-xs text-slate-500">
							{new Date(trip.departure_time).toLocaleString()}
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
							Seat Number (1 &ndash; {trip.total_seats})
						</label>
						<input
							type="number"
							required
							min={1}
							max={trip.total_seats}
							value={seatNumber}
							onChange={(e) => setSeatNumber(e.target.value)}
							className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
						/>
					</div>

					<div>
						<label className="mb-1 block text-xs font-medium text-slate-700">
							Voucher Code (optional)
						</label>
						<input
							type="text"
							placeholder="e.g. DEMO50"
							value={voucherCode}
							onChange={(e) => setVoucherCode(e.target.value)}
							className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase focus:border-blue-500 focus:outline-none"
						/>

						{activeVouchers.length > 0 && (
							<div className="mt-2 flex flex-wrap gap-1.5">
								{activeVouchers.map((v) => (
									<button
										key={v.id}
										type="button"
										onClick={() => setVoucherCode(v.code)}
										className="rounded-md bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
									>
										Use {v.code} ({formatCents(v.remaining_amount_cents)})
									</button>
								))}
							</div>
						)}
					</div>

					<div className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm">
						<div className="flex justify-between text-slate-600">
							<span>Ticket fare</span>
							<span>{formatCents(trip.price_cents)}</span>
						</div>
						{previewVoucherCents > 0 && (
							<div className="flex justify-between text-emerald-700">
								<span>Voucher credit ({matchedVoucher?.code})</span>
								<span>-{formatCents(previewVoucherCents)}</span>
							</div>
						)}
						<div className="flex justify-between border-t border-slate-200 pt-1.5 font-semibold text-slate-900">
							<span>Cash due</span>
							<span>{formatCents(previewCashCents)}</span>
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
							{submitting ? "Booking..." : "Confirm Booking"}
						</button>
					</div>
				</form>
			</div>
		</div>
	);
}