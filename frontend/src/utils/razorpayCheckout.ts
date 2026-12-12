import {
  createPaymentOrder,
  recordPaymentFailure,
  verifyPayment,
} from "../api/bookings";
import type { Booking } from "../types/facility";

interface RazorpaySuccessResponse {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

interface RazorpayFailedResponse {
  error?: {
    code?: string;
    description?: string;
    reason?: string;
    metadata?: {
      order_id?: string;
      payment_id?: string;
    };
  };
}

interface RazorpayInstance {
  open: () => void;
  on: (
    event: "payment.failed",
    callback: (response: RazorpayFailedResponse) => void
  ) => void;
}

interface RazorpayWindow extends Window {
  Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
}

export interface RazorpayCheckoutResult {
  outcome: "completed" | "failed" | "dismissed";
  booking?: Booking;
  message: string;
}

function loadRazorpayCheckoutScript(): Promise<boolean> {
  return new Promise((resolve) => {
    if ((window as RazorpayWindow).Razorpay) {
      resolve(true);
      return;
    }

    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      existing.addEventListener("load", () => resolve(true), { once: true });
      existing.addEventListener("error", () => resolve(false), { once: true });
      return;
    }

    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

/**
 * Creates a Razorpay order on the backend, opens official Razorpay Standard Checkout,
 * and verifies or records failure on the backend.
 */
export async function launchRazorpayCheckout(
  booking: Booking,
  token: string
): Promise<RazorpayCheckoutResult> {
  const order = await createPaymentOrder(booking.id, token);
  const loaded = await loadRazorpayCheckoutScript();
  const RazorpayConstructor = (window as RazorpayWindow).Razorpay;

  if (!loaded || !RazorpayConstructor) {
    throw new Error(
      "Unable to load Razorpay Checkout.js. Please check your internet connection and try again."
    );
  }

  return new Promise<RazorpayCheckoutResult>((resolve) => {
    let settled = false;

    const rzp = new RazorpayConstructor({
      key: order.key_id,
      amount: order.amount,
      currency: order.currency,
      name: "PlaySpace",
      description: `${booking.facility_name} · ${booking.booking_ref}`,
      order_id: order.order_id,
      prefill: {
        name: booking.player_name,
        email: booking.player_email,
        contact: booking.player_phone,
      },
      notes: {
        booking_ref: booking.booking_ref,
        facility_name: booking.facility_name,
      },
      theme: {
        color: "#174b32",
      },
      handler: async (resp: RazorpaySuccessResponse) => {
        if (settled) {
          return;
        }
        settled = true;
        try {
          const verified = await verifyPayment(
            {
              booking_id: booking.id,
              razorpay_order_id: resp.razorpay_order_id,
              razorpay_payment_id: resp.razorpay_payment_id,
              razorpay_signature: resp.razorpay_signature,
            },
            token
          );
          resolve({
            outcome: "completed",
            booking: verified.booking,
            message: verified.message,
          });
        } catch (err) {
          resolve({
            outcome: "failed",
            message:
              err instanceof Error
                ? err.message
                : "Payment signature verification failed on the server.",
          });
        }
      },
      modal: {
        ondismiss: () => {
          if (settled) {
            return;
          }
          settled = true;
          resolve({
            outcome: "dismissed",
            message:
              "Razorpay checkout was closed before payment completed. Your booking remains pending payment.",
          });
        },
      },
    });

    rzp.on("payment.failed", async (failedResp: RazorpayFailedResponse) => {
      if (settled) {
        return;
      }
      settled = true;

      const errInfo = failedResp.error || {};
      const orderId = errInfo.metadata?.order_id || order.order_id;
      const paymentId = errInfo.metadata?.payment_id;
      const description =
        errInfo.description ||
        errInfo.reason ||
        "Payment failed inside Razorpay Checkout.";

      try {
        const recorded = await recordPaymentFailure(
          {
            booking_id: booking.id,
            razorpay_order_id: orderId,
            razorpay_payment_id: paymentId,
            error_code: errInfo.code || "",
            error_description: description,
          },
          token
        );
        resolve({
          outcome: "failed",
          booking: recorded.booking,
          message: description,
        });
      } catch {
        resolve({
          outcome: "failed",
          message: description,
        });
      }
    });

    rzp.open();
  });
}
