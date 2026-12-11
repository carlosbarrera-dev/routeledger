export type UserRole = "PASSENGER" | "AGENT";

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

export function formatCents(cents: number): string 
{
	const dollars = (Math.abs(cents) / 100).toFixed(2);

	if (cents < 0) {
		return `-$${dollars}`;
	}

	return `$${dollars}`;
}