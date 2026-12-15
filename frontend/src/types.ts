export type UserRole = "PASSENGER" | "AGENT";
export type TicketStatus = "ACTIVE" | "REBOOKED" | "CANCELLED_VOUCHERED";
export type VoucherStatus = "ACTIVE" | "DEPLETED" | "EXPIRED";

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

export function formatCents(cents: number): string 
{
	const dollars = (Math.abs(cents) / 100).toFixed(2);

	if (cents < 0) {
		return `-$${dollars}`;
	}

	return `$${dollars}`;
}