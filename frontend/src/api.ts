import type {
	BookTicketPayload,
	LoginResponse,
	Ticket,
	Trip,
	TripFilters,
	User,
	Voucher,
} from "./types";

const API_URL = import.meta.env.VITE_API_URL;

async function parseErrorMessage(response: Response): Promise<string> 
{
	try {
		const data = await response.json();

		if (typeof data.detail === "string") {
			return data.detail;
		}

		// Flatten DRF field validation errors like { email: ["Already exists"] }
		const firstKey = Object.keys(data)[0];
		if (firstKey) {
			const val = data[firstKey];
			const msg = Array.isArray(val) ? val[0] : String(val);
			return `${firstKey}: ${msg}`;
		}
	} catch {
		// Fall back to HTTP status if response body is not JSON
	}

	return `Request failed with status ${response.status}`;
}

export async function registerUser(email: string, password: string): Promise<User> 
{
	const response = await fetch(`${API_URL}/api/auth/register/`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ email, password }),
	});

	if (!response.ok) {
		throw new Error(await parseErrorMessage(response));
	}

	return response.json();
}

export async function loginUser(email: string, password: string): Promise<LoginResponse> 
{
	const response = await fetch(`${API_URL}/api/auth/login/`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ email, password }),
	});

	if (!response.ok) {
		throw new Error(await parseErrorMessage(response));
	}

	return response.json();
}

export async function fetchCurrentUser(accessToken: string): Promise<User> 
{
	const response = await fetch(`${API_URL}/api/auth/me/`, {
		headers: {
			Authorization: `Bearer ${accessToken}`,
		},
	});

	if (!response.ok) {
		throw new Error(await parseErrorMessage(response));
	}

	return response.json();
}

export async function fetchTrips(filters: TripFilters): Promise<Trip[]> 
{
	const params = new URLSearchParams();

	if (filters.origin.trim()) {
		params.set("origin", filters.origin.trim());
	}

	if (filters.destination.trim()) {
		params.set("destination", filters.destination.trim());
	}

	if (filters.date.trim()) {
		params.set("date", filters.date.trim());
	}

	const queryString = params.toString();
	const url = queryString
		? `${API_URL}/api/trips/?${queryString}`
		: `${API_URL}/api/trips/`;

	const response = await fetch(url);

	if (!response.ok) {
		throw new Error(await parseErrorMessage(response));
	}

	return response.json();
}

export async function fetchTickets(accessToken: string): Promise<Ticket[]> 
{
	const response = await fetch(`${API_URL}/api/tickets/`, {
		headers: {
			Authorization: `Bearer ${accessToken}`,
		},
	});

	if (!response.ok) {
		throw new Error(await parseErrorMessage(response));
	}

	return response.json();
}

export async function fetchVouchers(accessToken: string): Promise<Voucher[]> 
{
	const response = await fetch(`${API_URL}/api/vouchers/`, {
		headers: {
			Authorization: `Bearer ${accessToken}`,
		},
	});

	if (!response.ok) {
		throw new Error(await parseErrorMessage(response));
	}

	return response.json();
}

export async function bookTicket(
	accessToken: string,
	payload: BookTicketPayload
): Promise<Ticket> 
{
	const response = await fetch(`${API_URL}/api/tickets/`, {
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			Authorization: `Bearer ${accessToken}`,
		},
		body: JSON.stringify(payload),
	});

	if (!response.ok) {
		throw new Error(await parseErrorMessage(response));
	}

	return response.json();
}