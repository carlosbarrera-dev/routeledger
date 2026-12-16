import { useState } from "react";
import type { FormEvent } from "react";
import { createSupportCase, updateSupportCase } from "../api";
import type {
	SupportCase,
	SupportCategory,
	SupportPriority,
	SupportStatus,
	Ticket,
	User,
} from "../types";

interface SupportPanelProps 
{
	user: User;
	accessToken: string;
	tickets: Ticket[];
	cases: SupportCase[];
	onRefresh: () => void;
}

type QueueFilter = "ALL" | "BREACHED" | SupportStatus;

const CATEGORY_LABELS: Record<SupportCategory, string> = {
	MISSED_BUS: "Missed Bus",
	VOUCHER_ISSUE: "Voucher Issue",
	REBOOK_HELP: "Rebooking Assistance",
	REFUND_INQUIRY: "Refund Inquiry",
};

function getPriorityClasses(priority: SupportPriority): string 
{
	if (priority === "URGENT") {
		return "rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-800";
	}

	if (priority === "HIGH") {
		return "rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800";
	}

	if (priority === "MEDIUM") {
		return "rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-800";
	}

	return "rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700";
}

function getStatusClasses(status: SupportStatus): string 
{
	if (status === "RESOLVED") {
		return "rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800";
	}

	if (status === "IN_PROGRESS") {
		return "rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-semibold text-indigo-800";
	}

	return "rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-800";
}

export function SupportPanel({
	user,
	accessToken,
	tickets,
	cases,
	onRefresh,
}: SupportPanelProps) 
{
	const [queueFilter, setQueueFilter] = useState<QueueFilter>("ALL");
	const [showCreateForm, setShowCreateForm] = useState(user.role === "PASSENGER");

	const [pnrCode, setPnrCode] = useState("");
	const [category, setCategory] = useState<SupportCategory>("MISSED_BUS");
	const [priority, setPriority] = useState<SupportPriority>("HIGH");
	const [subject, setSubject] = useState("");
	const [description, setDescription] = useState("");

	const [resolutionDrafts, setResolutionDrafts] = useState<Record<number, string>>({});
	const [submitting, setSubmitting] = useState(false);
	const [updatingId, setUpdatingId] = useState<number | null>(null);
	const [notice, setNotice] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);

	const breachedCount = cases.filter((c) => c.is_sla_breached).length;
	const openCount = cases.filter((c) => c.status === "OPEN").length;
	const inProgressCount = cases.filter((c) => c.status === "IN_PROGRESS").length;
	const resolvedCount = cases.filter((c) => c.status === "RESOLVED").length;

	const filteredCases = cases.filter((c) => {
		if (queueFilter === "BREACHED") {
			return c.is_sla_breached;
		}
		if (queueFilter !== "ALL") {
			return c.status === queueFilter;
		}
		return true;
	});

	async function handleCreateSubmit(event: FormEvent) 
	{
		event.preventDefault();
		setError(null);
		setNotice(null);
		setSubmitting(true);

		try {
			const created = await createSupportCase(accessToken, {
				pnr_code: pnrCode.trim() || undefined,
				category,
				priority,
				subject,
				description,
			});
			setNotice(`Opened support case ${created.case_number}.`);
			setPnrCode("");
			setSubject("");
			setDescription("");
			if (user.role === "AGENT") {
				setShowCreateForm(false);
			}
			onRefresh();
		} catch (err) {
			const message = err instanceof Error ? err.message : "Failed to create support case.";
			setError(message);
		} finally {
			setSubmitting(false);
		}
	}

	async function handleAgentAction(
		supportCase: SupportCase,
		action: "CLAIM" | "RESOLVE" | "REOPEN"
	) 
	{
		setError(null);
		setNotice(null);
		setUpdatingId(supportCase.id);

		try {
			if (action === "CLAIM") {
				await updateSupportCase(accessToken, supportCase.id, {
					assign_to_me: true,
					status: "IN_PROGRESS",
				});
				setNotice(`Claimed ${supportCase.case_number} and moved to IN_PROGRESS.`);
			} else if (action === "RESOLVE") {
				const note = (resolutionDrafts[supportCase.id] ?? supportCase.resolution_note).trim();
				await updateSupportCase(accessToken, supportCase.id, {
					assign_to_me: !supportCase.assigned_agent_email,
					status: "RESOLVED",
					resolution_note: note || "Resolved by support agent.",
				});
				setNotice(`Resolved ${supportCase.case_number}.`);
			} else {
				await updateSupportCase(accessToken, supportCase.id, {
					status: "IN_PROGRESS",
				});
				setNotice(`Reopened ${supportCase.case_number}.`);
			}

			onRefresh();
		} catch (err) {
			const message = err instanceof Error ? err.message : "Failed to update support case.";
			setError(message);
		} finally {
			setUpdatingId(null);
		}
	}

	return (
		<div className="space-y-6">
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

			{error && (
				<div className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
					<span>{error}</span>
					<button
						type="button"
						onClick={() => setError(null)}
						className="text-xs font-semibold text-red-700 hover:underline"
					>
						Dismiss
					</button>
				</div>
			)}

			{/* SLA Summary Strip */}
			<section className="grid gap-3 sm:grid-cols-4">
				<div className="rounded-xl border border-red-200 bg-red-50 p-4">
					<p className="text-xs font-semibold uppercase tracking-wide text-red-700">
						SLA Breached
					</p>
					<p className="mt-1 text-2xl font-bold text-red-900">{breachedCount}</p>
				</div>
				<div className="rounded-xl border border-slate-200 bg-white p-4">
					<p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
						Open
					</p>
					<p className="mt-1 text-2xl font-bold text-slate-900">{openCount}</p>
				</div>
				<div className="rounded-xl border border-slate-200 bg-white p-4">
					<p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
						In Progress
					</p>
					<p className="mt-1 text-2xl font-bold text-indigo-700">{inProgressCount}</p>
				</div>
				<div className="rounded-xl border border-slate-200 bg-white p-4">
					<p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
						Resolved
					</p>
					<p className="mt-1 text-2xl font-bold text-emerald-700">{resolvedCount}</p>
				</div>
			</section>

			{/* Create Support Case Form */}
			<section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
				<div className="flex items-center justify-between gap-2">
					<div>
						<h2 className="text-lg font-semibold text-slate-900">
							{user.role === "AGENT" ? "Log New Support Escalation" : "Open a Support Case"}
						</h2>
						<p className="text-xs text-slate-500">
							SLA deadlines auto-calculate by priority (Urgent: 2h, High: 6h, Medium: 24h, Low: 48h).
						</p>
					</div>
					<button
						type="button"
						onClick={() => setShowCreateForm((prev) => !prev)}
						className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
					>
						{showCreateForm ? "Hide Form" : "+ New Case"}
					</button>
				</div>

				{showCreateForm && (
					<form onSubmit={handleCreateSubmit} className="mt-4 space-y-4">
						<div className="grid gap-3 sm:grid-cols-3">
							<div>
								<label className="mb-1 block text-xs font-medium text-slate-700">
									Related Ticket PNR (optional)
								</label>
								<select
									value={pnrCode}
									onChange={(e) => setPnrCode(e.target.value)}
									className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
								>
									<option value="">None / General inquiry</option>
									{tickets.map((t) => (
										<option key={t.id} value={t.pnr_code}>
											{t.pnr_code} &bull; {t.trip.origin} &rarr; {t.trip.destination}
										</option>
									))}
								</select>
							</div>

							<div>
								<label className="mb-1 block text-xs font-medium text-slate-700">
									Category
								</label>
								<select
									value={category}
									onChange={(e) => setCategory(e.target.value as SupportCategory)}
									className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
								>
									<option value="MISSED_BUS">Missed Bus</option>
									<option value="VOUCHER_ISSUE">Voucher Issue</option>
									<option value="REBOOK_HELP">Rebooking Assistance</option>
									<option value="REFUND_INQUIRY">Refund Inquiry</option>
								</select>
							</div>

							<div>
								<label className="mb-1 block text-xs font-medium text-slate-700">
									Priority
								</label>
								<select
									value={priority}
									onChange={(e) => setPriority(e.target.value as SupportPriority)}
									className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
								>
									<option value="URGENT">Urgent (2h SLA)</option>
									<option value="HIGH">High (6h SLA)</option>
									<option value="MEDIUM">Medium (24h SLA)</option>
									<option value="LOW">Low (48h SLA)</option>
								</select>
							</div>
						</div>

						<div>
							<label className="mb-1 block text-xs font-medium text-slate-700">
								Subject
							</label>
							<input
								type="text"
								required
								maxLength={160}
								placeholder="e.g. Missed bus at Dallas terminal due to gate change"
								value={subject}
								onChange={(e) => setSubject(e.target.value)}
								className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
							/>
						</div>

						<div>
							<label className="mb-1 block text-xs font-medium text-slate-700">
								Details
							</label>
							<textarea
								required
								rows={3}
								placeholder="Describe what happened and how we can help..."
								value={description}
								onChange={(e) => setDescription(e.target.value)}
								className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
							/>
						</div>

						<div className="flex justify-end">
							<button
								type="submit"
								disabled={submitting}
								className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50"
							>
								{submitting ? "Submitting..." : "Submit Support Case"}
							</button>
						</div>
					</form>
				)}
			</section>

			{/* Queue Filter Pills & Case List */}
			<section className="space-y-3">
				<div className="flex flex-wrap items-center justify-between gap-3">
					<h2 className="text-lg font-semibold text-slate-900">
						{user.role === "AGENT" ? "Agent SLA Support Queue" : "My Support Cases"} (
						{filteredCases.length})
					</h2>

					<div className="flex flex-wrap gap-1.5">
						{(
							[
								["ALL", "All"],
								["BREACHED", `SLA Breached (${breachedCount})`],
								["OPEN", "Open"],
								["IN_PROGRESS", "In Progress"],
								["RESOLVED", "Resolved"],
							] as [QueueFilter, string][]
						).map(([key, label]) => (
							<button
								key={key}
								type="button"
								onClick={() => setQueueFilter(key)}
								className={
									queueFilter === key
										? "rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
										: "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
								}
							>
								{label}
							</button>
						))}
					</div>
				</div>

				{filteredCases.length === 0 ? (
					<p className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
						No support cases match this filter.
					</p>
				) : (
					<div className="space-y-3">
						{filteredCases.map((supportCase) => (
							<article
								key={supportCase.id}
								className={
									supportCase.is_sla_breached
										? "rounded-xl border-2 border-red-300 bg-white p-5 shadow-sm"
										: "rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
								}
							>
								<div className="flex flex-wrap items-center justify-between gap-2">
									<div className="flex flex-wrap items-center gap-2">
										<span className="font-mono text-sm font-bold text-slate-900">
											{supportCase.case_number}
										</span>
										<span className={getPriorityClasses(supportCase.priority)}>
											{supportCase.priority}
										</span>
										<span className={getStatusClasses(supportCase.status)}>
											{supportCase.status}
										</span>
										{supportCase.is_sla_breached && (
											<span className="rounded-full bg-red-600 px-2 py-0.5 text-xs font-bold text-white">
												SLA BREACHED
											</span>
										)}
									</div>

									<span className="text-xs text-slate-500">
										SLA Due: {new Date(supportCase.sla_due_at).toLocaleString()}
									</span>
								</div>

								<h3 className="mt-2 font-semibold text-slate-900">
									{supportCase.subject}
								</h3>
								<p className="mt-1 text-sm text-slate-600">{supportCase.description}</p>

								<div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
									<span>Category: {CATEGORY_LABELS[supportCase.category]}</span>
									<span>Opened by: {supportCase.created_by_email}</span>
									{supportCase.ticket_pnr && (
										<span className="font-mono font-semibold text-slate-700">
											PNR: {supportCase.ticket_pnr}
										</span>
									)}
									<span>
										Assigned: {supportCase.assigned_agent_email ?? "Unassigned"}
									</span>
								</div>

								{supportCase.resolution_note && (
									<div className="mt-3 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-900">
										<span className="font-semibold">Resolution Note:</span>{" "}
										{supportCase.resolution_note}
									</div>
								)}

								{user.role === "AGENT" && (
									<div className="mt-4 space-y-2 border-t border-slate-100 pt-3">
										{supportCase.status !== "RESOLVED" ? (
											<div className="flex flex-col gap-2 sm:flex-row">
												<input
													type="text"
													placeholder="Enter resolution note (e.g. Rebooked passenger to next coach)..."
													value={
														resolutionDrafts[supportCase.id] ??
														supportCase.resolution_note
													}
													onChange={(e) =>
														setResolutionDrafts({
															...resolutionDrafts,
															[supportCase.id]: e.target.value,
														})
													}
													className="flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs focus:border-blue-500 focus:outline-none"
												/>
												<div className="flex gap-2">
													{supportCase.status === "OPEN" && (
														<button
															type="button"
															disabled={updatingId === supportCase.id}
															onClick={() => handleAgentAction(supportCase, "CLAIM")}
															className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
														>
															Claim &amp; Start
														</button>
													)}
													<button
														type="button"
														disabled={updatingId === supportCase.id}
														onClick={() => handleAgentAction(supportCase, "RESOLVE")}
														className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
													>
														{updatingId === supportCase.id
															? "Saving..."
															: "Resolve Case"}
													</button>
												</div>
											</div>
										) : (
											<div className="flex items-center justify-between text-xs text-slate-500">
												<span>
													Resolved:{" "}
													{supportCase.resolved_at
														? new Date(supportCase.resolved_at).toLocaleString()
														: "Yes"}
												</span>
												<button
													type="button"
													disabled={updatingId === supportCase.id}
													onClick={() => handleAgentAction(supportCase, "REOPEN")}
													className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
												>
													Reopen
												</button>
											</div>
										)}
									</div>
								)}
							</article>
						))}
					</div>
				)}
			</section>
		</div>
	);
}