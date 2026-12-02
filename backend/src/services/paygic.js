import crypto from "crypto";
import axios from "axios";
import config from "../config/config.js";
import CONSTANTS from "../constants/constants.js";
import Constants from "../models/Constants.js";
import { ErrorHandler } from "../utils/errorHandlerUtils.js";

/**
 * Paygic (https://server.paygic.in/api/v2) payment gateway.
 *
 * Auth: a merchant token from /createMerchantToken (valid ~30 days) is sent in the
 * `token` header. Creating a new token can invalidate the previous one, so we cache
 * it in the Constants collection, refresh it after 25 days, never mint two at once,
 * and retry once with a fresh token if Paygic rejects the cached one.
 */

const TOKEN_KEY = "paygic_merchant_token";
const TOKEN_REFRESH_AFTER_DAYS = 25;
const REQUEST_TIMEOUT_MS = 15000;

const getPaygicConfig = () => {
  const { baseUrl, mid, password } = config.payment;
  if (!baseUrl || !mid || !password) {
    throw new ErrorHandler(
      "Paygic credentials are not configured (PAYMENT_URL, PAYMENT_MID, PAYMENT_PASSWORD)",
      500
    );
  }
  return { baseUrl: String(baseUrl).replace(/\/$/, ""), mid, password };
};

/** Paygic merchant token creation. */
const createPaymentGatewayToken = async () => {
  const { baseUrl, mid, password } = getPaygicConfig();

  let response;
  try {
    response = await axios.post(
      `${baseUrl}/createMerchantToken`,
      { mid, password },
      {
        headers: { "Content-Type": "application/json" },
        timeout: REQUEST_TIMEOUT_MS,
      }
    );
  } catch (error) {
    const message =
      error.response?.data?.msg || error.message || "Failed to create Paygic token";
    throw new ErrorHandler(`Paygic token error: ${message}`, 502);
  }

  const token = response.data?.data?.token;
  if (response.data?.status && token) {
    return token;
  }

  throw new ErrorHandler(
    response.data?.msg || "Failed to create Paygic merchant token",
    502
  );
};

// Shared in-flight refresh so concurrent requests don't mint competing tokens.
let tokenRefreshPromise = null;

const refreshToken = () => {
  if (!tokenRefreshPromise) {
    tokenRefreshPromise = (async () => {
      const token = await createPaymentGatewayToken();
      await Constants.findOneAndUpdate(
        { key: TOKEN_KEY },
        { value: token },
        { upsert: true, new: true }
      );
      return token;
    })().finally(() => {
      tokenRefreshPromise = null;
    });
  }
  return tokenRefreshPromise;
};

const getValidToken = async () => {
  const cached = await Constants.findOne({ key: TOKEN_KEY });
  if (!cached?.value) {
    return refreshToken();
  }

  const ageDays =
    (Date.now() - new Date(cached.updatedAt).getTime()) / (1000 * 60 * 60 * 24);
  if (!Number.isFinite(ageDays) || ageDays > TOKEN_REFRESH_AFTER_DAYS) {
    return refreshToken();
  }

  return cached.value;
};

const isTokenRejected = (error, data) => {
  const httpStatus = error?.response?.status;
  if (httpStatus === 401 || httpStatus === 403) return true;

  const message = String(data?.msg || data?.message || "").toLowerCase();
  return message.includes("token") || message.includes("unauthori");
};

/** POSTs to Paygic with the merchant token, retrying once with a fresh token if rejected. */
const postWithToken = async (path, body) => {
  const { baseUrl } = getPaygicConfig();

  const send = async (token) => {
    try {
      const response = await axios.post(`${baseUrl}${path}`, body, {
        headers: { "Content-Type": "application/json", token },
        timeout: REQUEST_TIMEOUT_MS,
      });
      return { data: response.data };
    } catch (error) {
      return { error, data: error.response?.data };
    }
  };

  let result = await send(await getValidToken());

  const failed = Boolean(result.error) || result.data?.status === false;
  if (failed && isTokenRejected(result.error, result.data)) {
    result = await send(await refreshToken());
  }

  if (result.error && !result.data) {
    throw result.error;
  }

  return result.data;
};

const RANDOM_FIRST_NAMES = [
  "Aarav", "Vivaan", "Aditya", "Arjun", "Rohan", "Karan", "Rahul", "Amit",
  "Vikram", "Sanjay", "Priya", "Ananya", "Neha", "Pooja", "Sneha", "Kavya",
  "Riya", "Divya", "Meera", "Isha",
];
const RANDOM_LAST_NAMES = [
  "Sharma", "Verma", "Gupta", "Singh", "Kumar", "Patel", "Mehta", "Joshi",
  "Agarwal", "Reddy", "Nair", "Iyer", "Chopra", "Malhotra", "Yadav", "Jain",
];
const RANDOM_EMAIL_DOMAINS = ["gmail.com", "yahoo.com", "outlook.com"];

const pick = (list) => list[crypto.randomInt(list.length)];

/** Random customer name + email sent to Paygic in place of real details. */
const generateRandomCustomer = () => {
  const first = pick(RANDOM_FIRST_NAMES);
  const last = pick(RANDOM_LAST_NAMES);
  const suffix = crypto.randomInt(100, 10000);
  return {
    name: `${first} ${last}`,
    email: `${first}.${last}${suffix}@${pick(RANDOM_EMAIL_DOMAINS)}`.toLowerCase(),
  };
};

/** Paygic payment page URL creation. */
const createPaymentLink = async (
  orderId,
  amount,
  mobileNumber,
  { backendUrl } = {}
) => {
  const { mid } = getPaygicConfig();

  const orderAmount = Number(amount);
  if (!Number.isFinite(orderAmount) || orderAmount <= 0) {
    throw new ErrorHandler("Invalid payment amount for Paygic", 400);
  }

  const publicBackendUrl = String(backendUrl || config.backendUrl).replace(
    /\/$/,
    ""
  );

  const randomCustomer = generateRandomCustomer();

  let data;
  try {
    data = await postWithToken("/createPaymentPage", {
      mid,
      merchantReferenceId: orderId,
      amount: orderAmount,
      customer_mobile: mobileNumber,
      customer_name: randomCustomer.name,
      customer_email: randomCustomer.email,
      // order_id lets /paymentRedirect confirm the order right away (same as Pay0/PayVST).
      redirect_URL: `${publicBackendUrl}/api/v1/tax/paymentRedirect?order_id=${encodeURIComponent(orderId)}`,
      failed_URL: "",
    });
  } catch (error) {
    if (error instanceof ErrorHandler) throw error;
    throw new ErrorHandler(
      `Failed to create Paygic payment URL: ${error.message}`,
      502
    );
  }

  const paymentUrl = data?.data?.payPageUrl;
  if (data?.status && paymentUrl) {
    return paymentUrl;
  }

  throw new ErrorHandler(
    data?.msg || "Failed to create Paygic payment URL",
    502
  );
};

/**
 * Paygic payment status check. Returns true only for a SUCCESS transaction.
 * Never throws, so one failing order can't abort the status-check cron loop.
 */
const getPaymentStatus = async (orderId) => {
  try {
    const { mid } = getPaygicConfig();
    const data = await postWithToken("/checkPaymentStatus", {
      mid,
      merchantReferenceId: orderId,
    });

    if (!data?.status) {
      return false;
    }

    const txnStatus = String(
      data.txnStatus || data.data?.txnStatus || ""
    ).toUpperCase();

    return txnStatus === CONSTANTS.PAYMENT.TRANSACTION_STATUS.SUCCESS;
  } catch (error) {
    console.error(
      "[Paygic getPaymentStatus error]:",
      error?.response?.data || error.message
    );
    return false;
  }
};

export default {
  createPaymentGatewayToken,
  createPaymentLink,
  getPaymentStatus,
};
