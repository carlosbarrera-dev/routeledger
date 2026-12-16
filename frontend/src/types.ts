export type UserRole = "PASSENGER" | "AGENT";
export type TicketStatus = "ACTIVE" | "REBOOKED" | "CANCELLED_VOUCHERED";
export type VoucherStatus = "ACTIVE" | "DEPLETED" | "EXPIRED";
export type AuditAction = "BOOKED" | "REBOOKED" | "REFUNDED";
export type SupportCategory =
	| "MISSED_BUS"
	| "VOUCHER_ISSUE"
	| "REBOOK_HELP"
	| "REFUND_INQUIRY";
export type SupportPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export type SupportStatus = "OPEN" | "IN_PROGRESS" | "RESOLVED";

export interface User 
{
	id: number;
	email: string;
	role: UserRole;
}

export interface LoginResponse 
{
	access: string;
	refresh: string;
	user: User;
}

export interface Trip 
{
	id: number;
	origin: string;
	destination: string;
	departure_time: string;
	price_cents: number;
	total_seats: number;
	available_seats: number;
}

export interface TripFilters 
{
	origin: string;
	destination: string;
	date: string;
}

export interface Ticket 
{
	id: number;
	pnr_code: string;
	passenger_email: string;
	trip: Trip;
	seat_number: number;
	status: TicketStatus;
	price_paid_cents: number;
	voucher_applied_cents: number;
	cash_paid_cents: number;
	created_at: string;
}

export interface Voucher 
{
	id: number;
	code: string;
	owner_email: string;
	source_pnr: string | null;
	initial_amount_cents: number;
	remaining_amount_cents: number;
	status: VoucherStatus;
	expires_at: string;
	created_at: string;
}

export interface BookTicketPayload 
{
	trip_id: number;
	seat_number: number;
	voucher_code?: string;
}

export interface CancelToVoucherResponse 
{
	ticket: Ticket;
	voucher: Voucher;
	idempotent_replay: boolean;
}

export interface RebookTicketPayload 
{
	new_trip_id: number;
	new_seat_number: number;
}

export interface RebookTicketResponse 
{
	old_ticket: Ticket;
	new_ticket: Ticket;
	fare_difference_cents: number;
	additional_charge_cents: number;
	change_voucher: Voucher | null;
	idempotent_replay: boolean;
}

export interface AuditLog 
{
	id: number;
	actor_email: string;
	actor_role: UserRole;
	ticket_pnr: string;
	route: string;
	action: AuditAction;
	metadata: Record<string, unknown>;
	created_at: string;
}

export interface SupportCase 
{
	id: number;
	case_number: string;
	created_by_email: string;
	assigned_agent_email: string | null;
	ticket_pnr: string | null;
	category: SupportCategory;
	priority: SupportPriority;
	status: SupportStatus;
	subject: string;
	description: string;
	resolution_note: string;
	sla_due_at: string;
	is_sla_breached: boolean;
	resolved_at: string | null;
	created_at: string;
	updated_at: string;
}

export interface CreateSupportCasePayload 
{
	pnr_code?: string;
	category: SupportCategory;
	priority: SupportPriority;
	subject: string;
	description: string;
}

export interface UpdateSupportCasePayload 
{
	status?: SupportStatus;
	priority?: SupportPriority;
	assign_to_me?: boolean;
	resolution_note?: string;
}

export function formatCents(cents: number): string 
{
	const dollars = (Math.abs(cents) / 100).toFixed(2);

	if (cents < 0) {
		return `-$${dollars}`;
	}

	return `$${dollars}`;
}