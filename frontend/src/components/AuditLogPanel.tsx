import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { fetchAuditLogs } from "../api";
import { formatCents } from "../types";
import type { AuditAction, AuditLog } from "../types";

interface AuditLogPanelProps 
{
	accessToken: string;
}

function getActionClasses(action: AuditAction): string 
{
	if (action === "BOOKED") {
		return "rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800";
	}

	if (action === "REBOOKED") {
		return "rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-800";
	}

	return "rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800";
}

function summarizeMetadata(log: AuditLog): string 
{
	const meta = log.metadata;

	if (log.action === "BOOKED") {
		const seat = meta.seat_number ?? "?";
		const fare = typeof meta.price_paid_cents === "number" ? formatCents(meta.price_paid_cents) : "$0.00";
		const voucher = typeof meta.voucher_code === "string" ? ` via ${meta.voucher_code}` : "";
		return `Seat ${seat} • Fare ${fare}${voucher}`;
	}

	if (log.action === "REBOOKED") {
		const newPnr = typeof meta.new_pnr === "string" ? meta.new_pnr : "N/A";
		const newSeat = meta.new_seat ?? "?";
		const diff = typeof meta.fare_difference_cents === "number" ? formatCents(meta.fare_difference_cents) : "$0.00";
		const changeVoucher =
			typeof meta.change_voucher_code === "string"
				? ` • Change voucher ${meta.change_voucher_code}`
				: "";
		return `New PNR ${newPnr} (Seat ${newSeat}) • Fare diff ${diff}${changeVoucher}`;
	}

	const voucherCode = typeof meta.voucher_code === "string" ? meta.voucher_code : "N/A";
	const amount =
		typeof meta.voucher_amount_cents === "number"
			? formatCents(meta.voucher_amount_cents)
			: "$0.00";
	return `Issued ${voucherCode} (${amount}) • Seat ${meta.seat_released ?? "?"} released`;
}

export function AuditLogPanel({ accessToken }: AuditLogPanelProps) 
{
	const [logs, setLogs] = useState<AuditLog[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [pnrFilter, setPnrFilter] = useState("");
	const [actionFilter, setActionFilter] = useState<AuditAction | "">("");

	async function loadLogs(pnr: string, action: AuditAction | "") 
	{
		setLoading(true);
		setError(null);

		try {
			const data = await fetchAuditLogs(accessToken, { pnr, action });
			setLogs(data);
		} catch (err) {
			const message = err instanceof Error ? err.message : "Failed to load audit logs.";
			setError(message);
		} finally {
			setLoading(false);
		}
	}

	useEffect(() => 
	{
		loadLogs("", "");
	}, [accessToken]);

	function handleSubmit(event: FormEvent) 
	{
		event.preventDefault();
		loadLogs(pnrFilter, actionFilter);
	}

	function handleClear() 
	{
		setPnrFilter("");
		setActionFilter("");
		loadLogs("", "");
	}

	return (
		<div className="space-y-4">
			<section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
				<div className="mb-4 flex flex-wrap items-center justify-between gap-2">
					<div>
						<h2 className="text-lg font-semibold text-slate-900">
							Immutable Financial &amp; Operations Audit Trail
						</h2>
						<p className="text-xs text-slate-500">
							Agent-only view (protected server-side by IsAgent RBAC).
						</p>
					</div>
					<span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
						{logs.length} Events
					</span>
				</div>

				<form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-3">
					<input
						type="text"
						placeholder="Filter by PNR (e.g. RL-)"
						value={pnrFilter}
						onChange={(e) => setPnrFilter(e.target.value)}
						className="rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase focus:border-blue-500 focus:outline-none"
					/>
					<select
						value={actionFilter}
						onChange={(e) => setActionFilter(e.target.value as AuditAction | "")}
						className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
					>
						<option value="">All Actions</option>
						<option value="BOOKED">BOOKED</option>
						<option value="REBOOKED">REBOOKED</option>
						<option value="REFUNDED">REFUNDED</option>
					</select>
					<div className="flex gap-2">
						<button
							type="submit"
							className="flex-1 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700"
						>
							Filter Logs
						</button>
						<button
							type="button"
							onClick={handleClear}
							className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
						>
							Clear
						</button>
					</div>
				</form>
			</section>

			{error && (
				<p className="rounded-lg bg-red-50 p-3 text-sm font-medium text-red-700">{error}</p>
			)}

			{loading ? (
				<p className="text-sm text-slate-500">Loading audit logs...</p>
			) : logs.length === 0 ? (
				<p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
					No audit events matched your filters.
				</p>
			) : (
				<div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
					<table className="w-full text-left text-sm">
						<thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
							<tr>
								<th className="px-4 py-3">Timestamp</th>
								<th className="px-4 py-3">Action</th>
								<th className="px-4 py-3">PNR &amp; Route</th>
								<th className="px-4 py-3">Actor</th>
								<th className="px-4 py-3">Operation Details</th>
							</tr>
						</thead>
						<tbody className="divide-y divide-slate-100">
							{logs.map((log) => (
								<tr key={log.id} className="hover:bg-slate-50">
									<td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
										{new Date(log.created_at).toLocaleString()}
									</td>
									<td className="whitespace-nowrap px-4 py-3">
										<span className={getActionClasses(log.action)}>
											{log.action}
										</span>
									</td>
									<td className="px-4 py-3">
										<div className="font-mono text-xs font-bold text-slate-900">
											{log.ticket_pnr}
										</div>
										<div className="text-xs text-slate-500">{log.route}</div>
									</td>
									<td className="px-4 py-3">
										<div className="text-xs font-medium text-slate-800">
											{log.actor_email}
										</div>
										<div className="text-[11px] text-slate-500">
											{log.actor_role}
										</div>
									</td>
									<td className="px-4 py-3 text-xs text-slate-700">
										{summarizeMetadata(log)}
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
		</div>
	);
}