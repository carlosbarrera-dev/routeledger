import { expect, test } from "@playwright/test";

test.describe("RouteLedger E2E Smoke Flows", () => 
{
	test("passenger books a seat, cancels to voucher, and cannot see agent audit tab", async ({ page }) => 
	{
		await page.goto("/");

		// Sign in via Passenger Demo shortcut
		await page.getByRole("button", { name: "Passenger Demo", exact: true }).click();
		await page.getByRole("button", { name: "Sign In", exact: true }).click();

		await expect(page.locator("header").getByText("passenger@routeledger.com")).toBeVisible();
		await expect(page.getByRole("button", { name: "Audit Trail" })).toHaveCount(0);

		// Book Seat 33 on the first available trip
		await page.getByRole("button", { name: "Book Seat", exact: true }).first().click();
		await expect(page.getByRole("heading", { name: "Book Seat" })).toBeVisible();

		const seatInput = page.locator('input[type="number"]');
		await seatInput.fill("33");
		await page.getByRole("button", { name: "Confirm Booking", exact: true }).click();

		// Capture the newly minted PNR from the confirmation banner
		const bookedBanner = page.getByText(/Booked RL-[A-Z0-9]{6}/);
		await expect(bookedBanner).toBeVisible();
		const bannerText = (await bookedBanner.textContent()) ?? "";
		const pnrMatch = bannerText.match(/RL-[A-Z0-9]{6}/);
		expect(pnrMatch).not.toBeNull();
		const pnr = pnrMatch![0];

		// Cancel that exact ticket to a voucher (releases Seat 33 so the test stays repeatable)
		const ticketCard = page.locator("article", { hasText: pnr });
		await ticketCard.getByRole("button", { name: "Cancel to Voucher", exact: true }).click();
		await ticketCard.getByRole("button", { name: /Confirm \$/ }).click();

		await expect(
			page.getByText(new RegExp(`Cancelled ${pnr} and issued voucher VCH-`))
		).toBeVisible();
	});

	test("agent accesses SLA Support Console and immutable Audit Trail", async ({ page }) => 
	{
		await page.goto("/");

		// Sign in via Agent Demo shortcut
		await page.getByRole("button", { name: "Agent Demo", exact: true }).click();
		await page.getByRole("button", { name: "Sign In", exact: true }).click();

		await expect(page.locator("header").getByText("agent@routeledger.com")).toBeVisible();

		// Verify Audit Trail renders persisted booking & refund events
		await page.getByRole("button", { name: "Audit Trail", exact: true }).click();
		await expect(
			page.getByRole("heading", { name: /Immutable Financial & Operations Audit Trail/i })
		).toBeVisible();
		await expect(page.locator("tbody tr").first()).toBeVisible();

		// Verify Agent SLA Support Console renders queue & SLA metrics
		await page.getByRole("button", { name: /SLA Support Console/i }).click();
		await expect(
			page.getByRole("heading", { name: /Agent SLA Support Queue/i })
		).toBeVisible();
		await expect(page.getByText("SLA Breached", { exact: true })).toBeVisible();
	});
});