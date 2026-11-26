import User from "../models/User.js";
import asyncHandler from "express-async-handler";
import ApiFeatures from "../utils/apiFeatures.js";
import Employee from "../models/Employee.js";
import CONSTANTS from "../constants/constants.js";
import { ErrorHandler } from "../utils/errorHandlerUtils.js";
import Tax from "../models/Tax.js";
import Wallet from "../models/Wallet.js";
import WalletTransaction from "../models/WalletTransaction.js";
import WithdrawalRequest from "../models/WithdrawalRequest.js";
import { deleteFile, uploadFile } from "../helpers/uploadHelpers.js";
import fs from "fs";
import os from "os";
import path from "path";
import { sendUsersListOnMail } from "../utils/sendNotifications.js";
import {
  formatReadableDateTime,
  formatIstDateTime,
  formatReportBoundaryLabel,
  parseReportDateRange,
} from "../helpers/dateHelper.js";
import ExcelJS from "exceljs";

const parseBooleanField = (value, defaultValue = false) => {
  if (value === undefined || value === null || value === "") {
    return defaultValue;
  }
  if (value === true || value === "true" || value === "on" || value === "1") {
    return true;
  }
  return false;
};

export const createEmployee = asyncHandler(async (req, res, next) => {
  try {
    const { username, email, password, contactNumber, name } = req.body;
    let states = req.body['states[]'] || []
    if (!Array.isArray(states)) {
      states = [states] // convert single item to array
    }

    let categories = req.body['categories[]'] || []
    if (!Array.isArray(categories)) {
      categories = [categories] // convert single item to array
    }

    const { image } = req?.files || {};

    if (!username || !password) {
      return next(new ErrorHandler("Username and password are required", 400));
    }

    const employeeExists = await Employee.findOne({ username, deleted: false });
    if (employeeExists) {
      return next(
        new ErrorHandler("Employee already exists with this username", 400)
      );
    }

    if (email) {
      const emailExists = await Employee.findOne({ email, deleted: false });
      if (emailExists) {
        return next(
          new ErrorHandler("Employee already exists with this email", 400)
        );
      }
    }

    if (contactNumber) {
      const contactExists = await Employee.findOne({
        contactNumber,
        deleted: false,
      });
      if (contactExists) {
        return next(
          new ErrorHandler(
            "Employee already exists with this contact number",
            400
          )
        );
      }
    }

    const uploadResponse = image ? await uploadFile(image, "new_image") : null;
    const employeeImage = uploadResponse?.url || null;
    const canViewContactNumber = parseBooleanField(req.body?.canViewContactNumber || false);
    const canRefund = parseBooleanField(req.body?.canRefund || false);
    const canWithdraw = parseBooleanField(req.body?.canWithdraw || false);

    const employee = await Employee.create({
      username,
      email,
      password,
      contactNumber,
      image: employeeImage,
      name,
      states,
      categories,
      canViewContactNumber,
      canRefund,
      canWithdraw,
    });

    res.status(201).json({
      success: true,
      message: "Employee registered successfully",
      employee: {
        _id: employee._id,
        username: employee.username,
        email: employee.email,
        contactNumber: employee.contactNumber,
        role: employee.role,
        status: employee.status,
        employeeImage: employee.image,
        states: employee.states,
        categories: employee.categories,
        name: employee.name,
        canViewContactNumber: employee.canViewContactNumber,
        canRefund: employee.canRefund,
        canWithdraw: employee.canWithdraw,
      },
    });
  } catch (error) {
    next(new ErrorHandler(error.message, 500));
  }
});

// view employee
export const viewManagers = asyncHandler(async (req, res) => {
  try {
    const resultsPerPage = Number(req.query.perPage) || 10;
    const baseQuery = Employee.find().select("-password");
    const apiFeatures = new ApiFeatures(baseQuery, req.query)
      .search(["username", "email", "contactNumber"])
      .filter();

    const filter = apiFeatures.query.getFilter();

    apiFeatures.pagination(resultsPerPage);

    const [managers, totalManagers] = await Promise.all([
      apiFeatures.query,
      Employee.countDocuments(filter),
    ]);

    res.status(200).json({
      success: true,
      managers,
      totalManagers,
      resultsPerPage,
      totalPages: Math.ceil(totalManagers / resultsPerPage),
      currentPage: Number(req.query.page) || 1,
    });
  } catch (error) {
    console.error("Error in viewManagers:", error);
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
});

// update employee
export const updateEmployee = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  const { username, email, password, contactNumber, status, name } = req.body;
  let states = req.body['states[]'] || req.body.states || [];
  if (!Array.isArray(states)) {
    states = states ? [states] : [];
  }
  states = states.filter((s) => typeof s === 'string' && s.trim() !== '');

  let categories = req.body['categories[]'] || req.body.categories || [];
  if (!Array.isArray(categories)) {
    categories = categories ? [categories] : [];
  }
  categories = categories.filter((c) => typeof c === 'string' && c.trim() !== '');

  const { image } = req.files || {};

  const employee = await Employee.findById(id).select("+password");
  if (!employee) return next(new ErrorHandler("Employee not found", 404));

  const isSelfUpdate = req.user._id.toString() === employee._id.toString();
  const isAdminEditingAdmin =
    employee.role === CONSTANTS.USER_ROLES.ADMIN && !isSelfUpdate;

  if (isAdminEditingAdmin && req.user.role !== CONSTANTS.USER_ROLES.ADMIN) {
    return next(
      new ErrorHandler("You are not allowed to modify another admin", 403)
    );
  }
  if (name !== undefined) {
    employee.name = name;
  }
  // Username update
  if (username && username !== employee.username) {
    const existingUser = await Employee.findOne({ username });
    if (existingUser)
      return next(new ErrorHandler("Username is already taken", 400));
    employee.username = username;
  }

  // Email update
  if (email && email.trim() !== employee.email) {
    const existingEmail = await Employee.findOne({ email: email.trim() });
    if (existingEmail)
      return next(new ErrorHandler("Email is already taken", 400));
    employee.email = email.trim();
  }

  // Contact update
  if (contactNumber && contactNumber.trim() !== employee.contactNumber) {
    const existingContact = await Employee.findOne({
      contactNumber: contactNumber.trim(),
    });
    if (existingContact)
      return next(new ErrorHandler("Contact number is already taken", 400));
    employee.contactNumber = contactNumber.trim();
  }

  // Password update
  if (password && String(password).trim() !== "") {
    employee.password = String(password).trim();
  }

  employee.states = states;
  employee.categories = categories;

  // Status update
  if (status !== undefined) {
    employee.status = status;
  }

  if (req.body.canViewContactNumber !== undefined) {
    employee.canViewContactNumber = parseBooleanField(req.body.canViewContactNumber);
  }

  if (req.body.canRefund !== undefined) {
    employee.canRefund = parseBooleanField(req.body.canRefund);
  }

  if (req.body.canWithdraw !== undefined) {
    employee.canWithdraw = parseBooleanField(req.body.canWithdraw);
  }

  // Image update
  if (image) {
    if (employee.image) {
      await deleteFile(employee.image);
    }
    const uploaded = await uploadFile(image, "employee_images");
    if (uploaded.isUploaded) {
      employee.image = uploaded.url;
    }
  }

  await employee.save();

  res.status(200).json({
    success: true,
    message: "Employee updated successfully",
    employee: {
      _id: employee._id,
      username: employee.username,
      email: employee.email,
      contactNumber: employee.contactNumber,
      role: employee.role,
      status: employee.status,
      image: employee.image,
      name: employee.name,
      states: employee.states,
      categories: employee.categories,
      canViewContactNumber: employee.canViewContactNumber,
      canRefund: employee.canRefund,
      canWithdraw: employee.canWithdraw,
    },
  });
});

// delete employee
export const deleteEmployee = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const employee = await Employee.findById(id);

  if (!employee) {
    res.status(404);
    throw new Error("Employee not found");
  }
  if (employee.role === CONSTANTS.USER_ROLES.ADMIN) {
    res.status(403);
    throw new Error("Admin cannot delete themselves");
  }
  await employee.delete();
  res
    .status(200)
    .json({ success: true, message: "Employee deleted successfully" });
});

// search
export const searchUsers = asyncHandler(async (req, res) => {
  try {
    const resultsPerPage = Number(req.query.perPage) || 10;

    const apiFeatures = new ApiFeatures(
      User.find().sort("-createdAt"),
      req.query
    )
      .search(["contactNumber"])
      .filter()
      .pagination(resultsPerPage);

    const filteredUsersQuery = apiFeatures.query.clone();
    const filteredUsersCount = await filteredUsersQuery.countDocuments();
    const users = await apiFeatures.query.lean();
    const totalUsersCount = await User.countDocuments();

    const userIds = users.map((user) => user._id);
    const wallets = await Wallet.find({ userId: { $in: userIds } })
      .select("userId balance heldBalance")
      .lean();
    const walletByUserId = new Map(
      wallets.map((wallet) => [wallet.userId.toString(), wallet])
    );

    const usersWithWallet = users.map((user) => {
      const wallet = walletByUserId.get(user._id.toString());
      const balance = wallet?.balance ?? 0;
      const heldBalance = wallet?.heldBalance ?? 0;
      return {
        ...user,
        walletBalance: balance,
        walletHeldBalance: heldBalance,
        walletAvailableBalance: Math.max(0, balance - heldBalance),
      };
    });

    res.status(200).json({
      success: true,
      users: usersWithWallet,
      resultsPerPage,
      totalUsersCount,
      filteredUsersCount,
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
});

export const triggerUsersExport = asyncHandler(async (req, res, next) => {
  res.status(202).json({
    success: true,
    message: "User export started. You will receive the file on email soon.",
  });

  process.nextTick(async () => {
    const tmpDir = path.join(os.tmpdir(), "user_exports");
    await fs.promises.mkdir(tmpDir, { recursive: true });
    const filePath = path.join(tmpDir, `users_${Date.now()}.csv`);
    const writeStream = fs.createWriteStream(filePath, { encoding: "utf8" });
    writeStream.write("S.No,Contact Number,Wallet Balance,Last Login,Created At\n");

    try {
      const wallets = await Wallet.find({}).select("userId balance heldBalance").lean();
      const walletByUserId = new Map(
        wallets.map((wallet) => [wallet.userId.toString(), wallet])
      );

      const cursor = User.find(
        { deleted: { $ne: true } },
        { contactNumber: 1, lastLogin: 1, createdAt: 1 }
      )
        .sort({ lastLogin: -1 })
        .cursor();

      let index = 1;
      for await (const user of cursor) {
        const contact = user.contactNumber || "";
        const wallet = walletByUserId.get(user._id.toString());
        const walletBalance = Math.max(
          0,
          (wallet?.balance ?? 0) - (wallet?.heldBalance ?? 0)
        );
        const lastLogin = user.lastLogin ? formatReadableDateTime(user.lastLogin) : "";
        const createdAt = user.createdAt ? formatReadableDateTime(user.createdAt) : "";
        writeStream.write(`${index},${contact},${walletBalance},${lastLogin},${createdAt}\n`);
        index += 1;
      }

      await new Promise((resolve, reject) => {
        writeStream.end(() => resolve());
        writeStream.on("error", reject);
      });

      await sendUsersListOnMail(filePath)
    } catch (err) {
      console.error("Error during user export job:", err.message);
    } finally {
      fs.promises.unlink(filePath).catch(() => { });
    }
  });
});

export const dashboardAnalytics = async (req, res) => {
  try {
    let { startDate, endDate } = req.query;
    const range = parseReportDateRange(startDate, endDate);
    if (range.error) {
      return res.status(400).json({ success: false, message: range.error });
    }

    startDate = range.start;
    endDate = range.end;
    let baseQuery = {
      createdAt: {
        $gte: startDate,
        $lte: endDate,
      },
    }

    const completedStatusQuery = {
      status: {
        $in: [
          CONSTANTS.ORDER_STATUS.CONFIRMED,
          CONSTANTS.ORDER_STATUS.CLOSED,
        ],
      },
    };

    const validCancelledQuery = {
      status: CONSTANTS.ORDER_STATUS.CANCELLED,
      cancellationReason: { $not: /^\s*\[AUTO\]/i },
    };

    let taxBaseQuery = {
      ...baseQuery,
      $or: [completedStatusQuery, validCancelledQuery],
    };

    const [
      userCount,
      employeeCount,
      totalTaxes,
      completedOrdersCount,
      cancelledOrdersCount,
      walletOrdersCount,
      borderTaxCount,
      roadTaxCount,
      allIndiaTaxCount,
      allIndiaPermitCount,
      totalAmount,
      totalRefundedAmount,
      totalCommission,
      totalGatewayAmountPaid,
      totalWalletBalance,
      totalWithdrawalsProcessed,
      totalWalletAmountUsed,
      categoryStatsRaw,
    ] = await Promise.all([
      User.countDocuments(baseQuery),
      Employee.countDocuments(baseQuery),
      Tax.countDocuments(taxBaseQuery),
      Tax.countDocuments({
        ...baseQuery,
        ...completedStatusQuery,
      }),
      Tax.countDocuments({
        ...baseQuery,
        ...validCancelledQuery,
      }),
      Tax.countDocuments({
        ...taxBaseQuery,
        paymentMethod: CONSTANTS.PAYMENT_METHOD.WALLET,
        gatewayAmountPaid: 0,
      }),
      Tax.countDocuments({
        ...taxBaseQuery,
        category: CONSTANTS.TAX_CATEGORIES.BORDER_TAX,
      }),
      Tax.countDocuments({
        ...taxBaseQuery,
        category: CONSTANTS.TAX_CATEGORIES.ROAD_TAX,
      }),
      Tax.countDocuments({
        ...taxBaseQuery,
        category: CONSTANTS.TAX_CATEGORIES.ALL_INDIA_TAX,
      }),
      Tax.countDocuments({
        ...taxBaseQuery,
        category: CONSTANTS.TAX_CATEGORIES.ALL_INDIA_PERMIT,
      }),
      Tax.aggregate([
        { $match: taxBaseQuery },
        { $group: { _id: null, total: { $sum: { $ifNull: ["$amount", 0] } } } },
      ]).then((result) => result[0]?.total || 0),
      Tax.aggregate([
        {
          $match: {
            ...baseQuery,
            ...validCancelledQuery,
          },
        },
        { $group: { _id: null, total: { $sum: { $ifNull: ["$amount", 0] } } } },
      ]).then((result) => result[0]?.total || 0),
      Tax.aggregate([
        { $match: taxBaseQuery },
        {
          $group: {
            _id: null,
            total: { $sum: { $ifNull: ["$commission", 0] } },
          },
        },
      ]).then((result) => result[0]?.total || 0),
      Tax.aggregate([
        { $match: taxBaseQuery },
        {
          $group: {
            _id: null,
            total: { $sum: { $ifNull: ["$gatewayAmountPaid", 0] } },
          },
        },
      ]).then((result) => result[0]?.total || 0),
      Wallet.aggregate([
        {
          $group: { _id: null, total: { $sum: { $ifNull: ["$balance", 0] } } },
        },
      ]).then((result) => result[0]?.total || 0),
      WithdrawalRequest.aggregate([
        {
          $match: {
            status: CONSTANTS.WITHDRAWAL_STATUS.COMPLETED,
            processedAt: { $gte: startDate, $lte: endDate },
          },
        },
        {
          $group: {
            _id: null,
            total: {
              $sum: {
                $ifNull: ["$payoutAmount", "$amount"],
              },
            },
          },
        },
      ]).then((result) => result[0]?.total || 0),
      WalletTransaction.aggregate([
        {
          $match: {
            type: CONSTANTS.WALLET_TRANSACTION_TYPE.TAX_DEBIT,
            createdAt: { $gte: startDate, $lte: endDate },
          },
        },
        {
          $lookup: {
            from: "taxes",
            localField: "orderId",
            foreignField: "orderId",
            as: "tax",
          },
        },
        {
          $match: {
            $or: [
              {
                "tax.status": {
                  $in: [
                    CONSTANTS.ORDER_STATUS.CONFIRMED,
                    CONSTANTS.ORDER_STATUS.CLOSED,
                  ],
                },
              },
              {
                "tax.status": CONSTANTS.ORDER_STATUS.CANCELLED,
                "tax.cancellationReason": { $not: /^\s*\[AUTO\]/i },
              },
            ],
          },
        },
        { $group: { _id: null, total: { $sum: { $ifNull: ["$amount", 0] } } } },
      ]).then((result) => result[0]?.total || 0),
      Tax.aggregate([
        { $match: taxBaseQuery },
        {
          $group: {
            _id: "$category",
            totalAmount: { $sum: { $ifNull: ["$amount", 0] } },
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

    const categoryStats = {};
    categoryStatsRaw.forEach((item) => {
      if (item._id) {
        categoryStats[item._id] = {
          count: item.count || 0,
          amount: item.totalAmount || 0,
        };
      }
    });

    const govtTaxAmount = Math.max(0, totalAmount - totalCommission);
    const expectedDayEndBalance =
      totalCommission +
      totalRefundedAmount -
      totalWithdrawalsProcessed -
      totalWalletAmountUsed;
    const expectedSystemBalance = totalAmount - totalWithdrawalsProcessed;
    const netRevenue = totalCommission;

    res.status(200).json({
      success: true,
      message: "Data fetch success",
      counts: {
        users: userCount,
        employees: employeeCount,
        totalOrders: totalTaxes,
        completedOrders: completedOrdersCount,
        cancelledOrders: cancelledOrdersCount,
        walletOrders: walletOrdersCount,
        borderTax: borderTaxCount,
        roadTax: roadTaxCount,
        allIndiaTax: allIndiaTaxCount,
        allIndiaPermit: allIndiaPermitCount,
        totalRefundedAmount,
        totalAmount,
        govtTaxAmount,
        totalGatewayAmountPaid,
        totalCommission,
        totalWalletBalance,
        totalWithdrawalsProcessed,
        totalWalletAmountUsed,
        expectedSystemBalance,
        expectedDayEndBalance,
        netRevenue,
        categoryStats,
      },
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};

export const exportFinancialReportExcel = async (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const range = parseReportDateRange(startDate, endDate);
    if (range.error) {
      return res.status(400).json({ success: false, message: range.error });
    }

    const { start, end } = range;
    const rangeLabel = `${formatReportBoundaryLabel(startDate)} to ${formatReportBoundaryLabel(endDate)}`;
    const fileSafe = (value) => String(value).replace("T", "_").replace(/:/g, "-");

    const taxes = await Tax.find({
      createdAt: { $gte: start, $lte: end },
      $or: [
        {
          status: {
            $in: [
              CONSTANTS.ORDER_STATUS.CONFIRMED,
              CONSTANTS.ORDER_STATUS.CLOSED,
            ],
          },
        },
        {
          status: CONSTANTS.ORDER_STATUS.CANCELLED,
          cancellationReason: { $not: /^\s*\[AUTO\]/i },
        },
      ],
    })
      .populate("userId", "name username contactNumber mobileNumber email")
      .sort({ createdAt: -1 });

    const workbook = new ExcelJS.Workbook();
    workbook.creator = "Vehicle State Tax Admin";
    workbook.created = new Date();

    const worksheet = workbook.addWorksheet("Financial Report");

    // Title Row - Simple dark text, no green colors
    worksheet.mergeCells("A1:I1");
    const titleCell = worksheet.getCell("A1");
    titleCell.value = `Financial Payments Report (${rangeLabel})`;
    titleCell.font = { name: "Calibri", size: 12, bold: true, color: { argb: "FF111827" } };
    titleCell.alignment = { vertical: "middle", horizontal: "center" };
    worksheet.getRow(1).height = 24;

    // Header Row - Simple light gray background
    const headerRow = worksheet.getRow(2);
    headerRow.values = [
      "Date & Time",
      "Order ID",
      "Mobile Number",
      "Vehicle Number",
      "Payment Status",
      "Payment Method",
      "Gateway Amount (₹)",
      "Wallet Amount (₹)",
      "Total Amount (₹)",
    ];

    headerRow.font = { name: "Calibri", size: 10, bold: true, color: { argb: "FF111827" } };
    headerRow.eachCell((cell) => {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFF3F4F6" },
      };
      cell.alignment = { vertical: "middle", horizontal: "center" };
      cell.border = {
        top: { style: "thin", color: { argb: "FFD1D5DB" } },
        left: { style: "thin", color: { argb: "FFD1D5DB" } },
        bottom: { style: "thin", color: { argb: "FF9CA3AF" } },
        right: { style: "thin", color: { argb: "FFD1D5DB" } },
      };
    });
    headerRow.height = 22;

    // Data Rows
    taxes.forEach((tax) => {
      const mobileNumber =
        tax.mobileNumber ||
        tax.userId?.contactNumber ||
        tax.userId?.mobileNumber ||
        "N/A";

      let paymentStatusStr = "Pending";
      if (
        tax.status === CONSTANTS.ORDER_STATUS.CONFIRMED ||
        tax.status === CONSTANTS.ORDER_STATUS.CLOSED
      ) {
        paymentStatusStr = "Completed";
      } else if (tax.status === CONSTANTS.ORDER_STATUS.CANCELLED) {
        paymentStatusStr = "Cancelled";
      } else if (tax.paymentStatus === CONSTANTS.PAYMENT_STATUS.COMPLETED) {
        paymentStatusStr = "Completed";
      } else if (tax.paymentStatus === CONSTANTS.PAYMENT_STATUS.FAILED) {
        paymentStatusStr = "Failed";
      }

      let paymentMethodStr = "Gateway";
      if (tax.gatewayAmountPaid > 0 && tax.walletAmountPaid > 0) {
        paymentMethodStr = "Gateway + Wallet";
      } else if (
        tax.paymentMethod === CONSTANTS.PAYMENT_METHOD.WALLET ||
        tax.gatewayAmountPaid === 0
      ) {
        paymentMethodStr = "Wallet";
      } else if (tax.paymentMethod === CONSTANTS.PAYMENT_METHOD.UPI) {
        paymentMethodStr = "UPI";
      } else if (tax.paymentMethod === CONSTANTS.PAYMENT_METHOD.GATEWAY) {
        paymentMethodStr = "Gateway";
      }

      const formattedDate = formatIstDateTime(tax.createdAt);

      const row = worksheet.addRow([
        formattedDate,
        tax.orderId || "",
        mobileNumber,
        tax.vehicleNumber || "",
        paymentStatusStr,
        paymentMethodStr,
        tax.gatewayAmountPaid || 0,
        tax.walletAmountPaid || 0,
        tax.amount || 0,
      ]);

      row.font = { name: "Calibri", size: 10, color: { argb: "FF1F2937" } };
      row.getCell(1).alignment = { horizontal: "center" };
      row.getCell(2).alignment = { horizontal: "center" };
      row.getCell(3).alignment = { horizontal: "center" };
      row.getCell(4).alignment = { horizontal: "center" };
      row.getCell(5).alignment = { horizontal: "center" };
      row.getCell(6).alignment = { horizontal: "center" };
      row.getCell(7).alignment = { horizontal: "right" };
      row.getCell(7).numFmt = '"₹"#,##0.00';
      row.getCell(8).alignment = { horizontal: "right" };
      row.getCell(8).numFmt = '"₹"#,##0.00';
      row.getCell(9).alignment = { horizontal: "right" };
      row.getCell(9).numFmt = '"₹"#,##0.00';

      row.eachCell((cell) => {
        cell.border = {
          top: { style: "thin", color: { argb: "FFE5E7EB" } },
          left: { style: "thin", color: { argb: "FFE5E7EB" } },
          bottom: { style: "thin", color: { argb: "FFE5E7EB" } },
          right: { style: "thin", color: { argb: "FFE5E7EB" } },
        };
      });
    });

    // Reduced column widths
    const tightWidths = [22, 15, 14, 14, 14, 15, 15, 15, 15];
    worksheet.columns.forEach((column, index) => {
      let maxLength = 0;
      column.eachCell({ includeEmpty: true }, (cell) => {
        const columnLength = cell.value ? cell.value.toString().length : 8;
        if (columnLength > maxLength) {
          maxLength = columnLength;
        }
      });
      const suggestedWidth = Math.max(maxLength + 1, 10);
      const defaultTightWidth = tightWidths[index] || 14;
      column.width = Math.min(suggestedWidth, defaultTightWidth);
    });

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=Financial_Report_${fileSafe(startDate)}_to_${fileSafe(endDate)}.xlsx`
    );

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message,
    });
  }
};
