"use strict";

require("dotenv").config();

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { Readable } = require("stream");
const express = require("express");
const cors = require("cors");
const compression = require("compression");
const multer = require("multer");
const { createClient } = require("@supabase/supabase-js");
const {
    deletePDF,
    fileExists,
    generateSignedUrl,
    getDiagnostics,
    getPDFObject,
    serializeR2Error,
    testConnection,
    uploadPDF
} = require("./api/services/r2");
const {
    hashPassword,
    isPasswordHash,
    timingSafeEqualString,
    verifyPassword
} = require("./api/utils/passwords");

const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === "production";
const MAX_PDF_SIZE = 200 * 1024 * 1024;
const ATTENDANCE_SESSION_COLUMNS = "id, course_id, batch_id, subject, lecture_title, duration_minutes, start_time, end_time, status, created_by, created_at, session_id";
const ATTENDANCE_RESPONSE_COLUMNS = "id, session_id, student_id, response, response_time, created_at";
const STUDENT_COLUMNS = "id, password, course, session_id, fees_status, due_date, payment_note, name, father_name, mobile, email, address, course_id, batch_id, admission_date, account_status, created_at, alternate_mobile, batch, course_duration, failed_attempts, locked_until, last_failed_login, student_name";
const STUDENT_ADMIN_COLUMNS = "id, course, fees_status, due_date, payment_note, name, father_name, mobile, email, address, course_id, batch_id, admission_date, account_status, created_at, alternate_mobile, batch, course_duration";
const STUDENT_FEE_COLUMNS = "id, student_id, total_fee, admission_fee, remaining_fee, total_emis, status, paid_amount, institute_id";
const EMI_COLUMNS = "id, student_id, emi_number, amount, due_date, paid_date, status, payment_id, institute_id";
const PAYMENT_COLUMNS = "id, student_id, emi_id, amount, payment_mode, transaction_id, payment_date, remark, institute_id";
const ANNOUNCEMENT_COLUMNS = "id, title, message, target_course, created_at, institute_id, all_courses, content, expires_at, is_pinned, target_courses";
const COURSE_COLUMNS = "id, course_name, duration, total_fee, description, created_at, institute_id";
const ENQUIRY_SELECT_COLUMNS = "*";
const ENQUIRY_STATUSES = ["new", "pending", "contacted", "follow_up", "interested", "approved", "accepted", "rejected", "student_created", "converted", "closed"];
const OTP_EXPIRY_MS = Number(process.env.OTP_EXPIRY_SECONDS || 300) * 1000;
const OTP_RESEND_MS = Number(process.env.OTP_RESEND_SECONDS || 60) * 1000;
const OTP_MAX_ATTEMPTS = Number(process.env.OTP_MAX_ATTEMPTS || 5);
const OTP_VERIFIED_MS = Number(process.env.OTP_VERIFIED_SECONDS || 20 * 60) * 1000;
const DB = {
    batches: {
        table: "batches",
        columns: "id, course_id, batch_name, timing, status",
        id: "id",
        courseId: "course_id",
        name: "batch_name",
        timing: "timing",
        status: "status"
    },
    students: {
        table: "students",
        batchId: "batch_id",
        courseId: "course_id"
    },
    attendanceSessions: {
        table: "attendance_sessions",
        batchId: "batch_id",
        courseId: "course_id"
    },
    attendanceResponses: {
        table: "attendance_responses",
        response: "response",
        responseTime: "response_time"
    }
};
const PUBLIC_SKILL_CATEGORIES = [
    { slug: "basic", title: "Basic Skill Programs", description: "Short duration basic computer training courses.", type: "skill" },
    { slug: "diploma", title: "Diploma Programs", description: "Diploma level computer courses with practical training.", type: "skill" },
    { slug: "advanced-diploma", title: "Advanced Diploma Programs", description: "Advanced diploma programs for professional careers.", type: "skill" }
];
const PUBLIC_COMPETITION_CATEGORIES = [
    { slug: "teaching-exams", title: "Teaching Exams", description: "PRE PTET, PRE BSTC, REET and teacher recruitment preparation.", type: "competition" },
    { slug: "rajasthan-government-exams", title: "Rajasthan Government Exams", description: "Rajasthan LDC, Police, Patwari, VDO and Jail Prahari preparation.", type: "competition" },
    { slug: "central-government-exams", title: "Central Government Exams", description: "SSC GD, Railway Group D, Loco Pilot and Banking preparation.", type: "competition" }
];
const PUBLIC_COURSE_CATALOG = [
    { slug: "hindi-typing", title: "Hindi Typing", category: "Basic Skill Programs", duration: "3 Months", price: 2500, description: "Hindi typing course with regular speed and accuracy practice." },
    { slug: "english-typing", title: "English Typing", category: "Basic Skill Programs", duration: "3 Months", price: 2500, description: "English typing course for speed, accuracy and office work." },
    { slug: "computer-basics", title: "Computer Basics", category: "Basic Skill Programs", duration: "3 Months", price: 3000, description: "Basic computer operation, internet, email and office foundation training." },
    { slug: "rscit", aliases: ["rs-cit"], title: "RS-CIT", category: "Basic Skill Programs", duration: "3 Months", price: 3500, description: "Rajasthan State Certificate in IT preparation and practical training." },
    { slug: "ccc", title: "CCC", category: "Basic Skill Programs", duration: "3 Months", price: 3500, description: "Course on Computer Concepts for digital literacy and practical computer use." },
    { slug: "office-management", title: "Office Management", category: "Basic Skill Programs", duration: "3 Months", price: 5000, description: "Office documentation, file handling, communication and computer workflow training." },
    { slug: "advanced-excel", title: "Advanced Excel", category: "Basic Skill Programs", duration: "2 Months", price: 4500, description: "Advanced Excel formulas, reports, data handling and office automation." },
    { slug: "dca", title: "DCA", category: "Diploma Programs", duration: "6 Months", price: 12000, description: "Diploma in Computer Application with office, internet and practical IT training." },
    { slug: "ddeo", title: "DDEO", category: "Diploma Programs", duration: "6 Months", price: 12000, description: "Diploma in Data Entry Operation focused on typing, accuracy and office data work." },
    { slug: "dwd", title: "DWD", category: "Diploma Programs", duration: "6 Months", price: 15000, description: "Diploma in Web Designing with HTML, CSS, design and practical website work." },
    { slug: "ditgit", title: "DITGIT", category: "Diploma Programs", duration: "6 Months", price: 15000, description: "Diploma in Graphics and IT with creative software and computer skills." },
    { slug: "ddi", title: "DDI", category: "Diploma Programs", duration: "6 Months", price: 15000, description: "Diploma in Digital Imaging for image editing and design workflows." },
    { slug: "dcis", title: "DCIS", category: "Diploma Programs", duration: "6 Months", price: 15000, description: "Diploma in CCTV and Security Systems with practical setup guidance." },
    { slug: "dcfa", title: "DCFA", category: "Diploma Programs", duration: "6 Months", price: 18000, description: "Diploma in Computerized Financial Accounting." },
    { slug: "rscfa", aliases: ["rs-cfa"], title: "RS-CFA", category: "Diploma Programs", duration: "6 Months", price: 18000, description: "Rajasthan State Certificate in Financial Accounting." },
    { slug: "adfa", title: "ADFA", category: "Advanced Diploma Programs", duration: "12 Months", price: 26000, description: "Advanced Diploma in Financial Accounting." },
    { slug: "adca", title: "ADCA", category: "Advanced Diploma Programs", duration: "12 Months", price: 24000, description: "Advanced Diploma in Computer Application." },
    { slug: "adom", title: "ADOM", category: "Advanced Diploma Programs", duration: "12 Months", price: 24000, description: "Advanced Diploma in Office Management." },
    { slug: "adch", title: "ADCH", category: "Advanced Diploma Programs", duration: "12 Months", price: 26000, description: "Advanced Diploma in Computer Hardware." },
    { slug: "adns", title: "ADNS", category: "Advanced Diploma Programs", duration: "12 Months", price: 28000, description: "Advanced Diploma in Networking and Security." },
    { slug: "adwd", title: "ADWD", category: "Advanced Diploma Programs", duration: "12 Months", price: 28000, description: "Advanced Diploma in Web Designing." },
    { slug: "adda", title: "ADDA", category: "Advanced Diploma Programs", duration: "12 Months", price: 30000, description: "Advanced Diploma in Data Analytics." },
    { slug: "adfd", title: "ADFD", category: "Advanced Diploma Programs", duration: "12 Months", price: 32000, description: "Advanced Diploma in Full Stack Development." },
    { slug: "pre-ptet", title: "PRE PTET", category: "Teaching Exams", duration: "26 Weeks", price: 999, description: "PRE PTET preparation for teacher education entrance exam aspirants." },
    { slug: "pre-bstc", title: "PRE BSTC", category: "Teaching Exams", duration: "26 Weeks", price: 999, description: "PRE BSTC preparation with exam-oriented practice and guidance." },
    { slug: "reet-pre", title: "REET PRE", category: "Teaching Exams", duration: "6 Months", price: 999, description: "REET pre-level preparation for teaching exam aspirants." },
    { slug: "reet-mains", title: "REET Mains", category: "Teaching Exams", duration: "6 Months", price: 999, description: "REET mains preparation with syllabus coverage and practice tests." },
    { slug: "mother-teacher-bharti", title: "Mother Teacher Bharti", category: "Teaching Exams", duration: "6 Months", price: 999, description: "Mother Teacher Bharti exam preparation and guidance." },
    { slug: "second-grade-teacher", title: "Second Grade Teacher", category: "Teaching Exams", duration: "6 Months", price: 999, description: "Second Grade Teacher recruitment exam preparation." },
    { slug: "first-grade-teacher", title: "First Grade Teacher", category: "Teaching Exams", duration: "6 Months", price: 999, description: "First Grade Teacher recruitment exam preparation." },
    { slug: "ldc", title: "LDC", category: "Rajasthan Government Exams", duration: "6 Months", price: 999, description: "Rajasthan LDC exam preparation with regular practice." },
    { slug: "rajasthan-police", title: "Rajasthan Police", category: "Rajasthan Government Exams", duration: "6 Months", price: 999, description: "Rajasthan Police recruitment preparation." },
    { slug: "patwari", title: "Patwari", category: "Rajasthan Government Exams", duration: "6 Months", price: 999, description: "Rajasthan Patwari exam preparation." },
    { slug: "vdo", title: "VDO", category: "Rajasthan Government Exams", duration: "6 Months", price: 999, description: "VDO exam preparation with guided practice." },
    { slug: "jail-prahari", title: "Jail Prahari", category: "Rajasthan Government Exams", duration: "6 Months", price: 999, description: "Jail Prahari exam preparation." },
    { slug: "ssc-gd", title: "SSC GD", category: "Central Government Exams", duration: "6 Months", price: 999, description: "SSC GD preparation for central government aspirants." },
    { slug: "railway-group-d", title: "Railway Group D", category: "Central Government Exams", duration: "6 Months", price: 999, description: "Railway Group D preparation course for central government railway recruitment exams." },
    { slug: "loco-pilot", title: "Loco Pilot", category: "Central Government Exams", duration: "6 Months", price: 999, description: "Loco Pilot exam preparation with technical and general practice." },
    { slug: "banking", title: "Banking", category: "Central Government Exams", duration: "6 Months", price: 999, description: "Banking exam preparation with reasoning, maths and awareness practice." }
];
const PUBLIC_SERVICES = [
    { slug: "accounting-gst", title: "Accounting & GST", icon: "receipt-text", description: "Accounting, GST registration, ITR filing and book keeping services.", features: ["GST registration and return support", "Book keeping", "ITR filing"], process: ["Discuss requirement", "Collect documents", "Complete filing or setup"], audience: "Students, shops, firms and local businesses" },
    { slug: "business-registration", title: "Business Registration", icon: "file-check-2", description: "Firm registration, MSME registration aur Shop Act license services.", features: ["MSME registration", "Firm registration", "Shop Act guidance"], process: ["Document checklist", "Application preparation", "Registration support"], audience: "New businesses and local entrepreneurs" },
    { slug: "it-software", title: "IT & Software", icon: "monitor-cog", description: "Tally Prime setup, Busy software aur accounting software installation.", features: ["Software setup", "Basic training", "Troubleshooting"], process: ["Requirement check", "Installation", "Training and support"], audience: "Offices and accounting users" },
    { slug: "ads-promotion", title: "Ads & Promotion", icon: "megaphone", description: "Facebook Ads, Instagram Ads, YouTube Ads aur lead generation campaigns.", features: ["Campaign planning", "Creative setup", "Lead tracking"], process: ["Goal planning", "Campaign launch", "Performance review"], audience: "Businesses that need enquiries and local reach" },
    { slug: "creative-design", title: "Creative & Design", icon: "palette", description: "Poster design, banner design, social media graphics aur reels creation.", features: ["Poster design", "Social media creatives", "Reels and banner support"], process: ["Brief", "Design", "Revision and delivery"], audience: "Brands, institutes and local shops" },
    { slug: "website-development", title: "Website Development", icon: "globe-2", description: "Website update, speed optimization, backup aur security maintenance.", features: ["Business website", "Maintenance", "Speed and security"], process: ["Plan structure", "Build pages", "Launch and maintain"], audience: "Businesses, coaching centres and service providers" },
    { slug: "ecommerce-development", title: "E-Commerce Development", icon: "shopping-cart", description: "Online store setup, product listing, product management and payment gateway integration.", features: ["Store setup", "Product listing", "Payment gateway guidance"], process: ["Catalogue planning", "Store setup", "Launch support"], audience: "Sellers moving online" },
    { slug: "seo-services", title: "SEO Services", icon: "search-check", description: "Website SEO, Google ranking aur local business promotion.", features: ["Local SEO", "On-page SEO", "Google profile guidance"], process: ["Audit", "Optimization", "Monthly improvements"], audience: "Businesses that want search visibility" }
];
const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_PDF_SIZE }
});
const OTP_CHALLENGES = new Map();
const OTP_VERIFIED_TOKENS = new Map();

function addMonths(dateString, months) {
    const match = String(dateString || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return "";
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    date.setUTCMonth(date.getUTCMonth() + Number(months || 0));
    return date.toISOString().slice(0, 10);
}

function generatePublicStudentId() {
    const stamp = new Date();
    return "VA" + String(stamp.getFullYear()).slice(2) +
        String(stamp.getMonth() + 1).padStart(2, "0") +
        String(stamp.getDate()).padStart(2, "0") +
        String(Math.floor(Math.random() * 9000) + 1000);
}

function generateStudentPassword(mobile) {
    const suffix = normalizePhone(mobile).slice(-4) || String(Math.floor(Math.random() * 9000) + 1000);
    return "VA@" + suffix;
}

function parsePositiveInt(value, fallback, maxValue) {
    const number = Math.floor(Number(value));
    const safeFallback = Math.max(1, Math.floor(Number(fallback) || 1));
    if (!Number.isFinite(number) || number < 1) return safeFallback;
    return Math.min(number, Math.max(1, Math.floor(Number(maxValue) || number)));
}

function getPageSettings(request, defaults) {
    const settings = defaults || {};
    const page = parsePositiveInt(request.query.page, settings.page || 1, 100000);
    const limit = parsePositiveInt(request.query.limit || request.query.page_size, settings.limit || 25, settings.max || 100);
    return {
        page: page,
        limit: limit,
        from: (page - 1) * limit,
        to: (page - 1) * limit + limit - 1
    };
}

function sendPaged(response, rows, count, pageSettings) {
    const total = Number(count || 0);
    response.json({
        success: true,
        rows: rows || [],
        data: rows || [],
        page: pageSettings.page,
        limit: pageSettings.limit,
        total: total,
        total_pages: Math.max(1, Math.ceil(total / pageSettings.limit)),
        has_more: pageSettings.to + 1 < total
    });
}

function applyIlikeOr(query, columns, search) {
    const term = String(search || "").trim();
    if (!term) return query;
    const escaped = term.replace(/[%(),]/g, " ");
    return query.or(columns.map(function (column) {
        return column + ".ilike.%" + escaped + "%";
    }).join(","));
}

async function countRows(client, tableName, columns, configure) {
    let query = client.from(tableName).select(columns || "id", { count: "exact", head: true });
    if (typeof configure === "function") {
        query = configure(query);
    }
    const result = await query;
    if (result.error) throw result.error;
    return Number(result.count || 0);
}

function shouldIncludeDebug(request) {
    return String(request && request.query && request.query.debug || "").trim() === "1" ||
        process.env.API_DEBUG_PAYLOADS === "true";
}

function readFrontendSupabaseConfig() {
    const configPath = path.join(__dirname, "JS", "supabase-config.js");
    if (!fs.existsSync(configPath)) return {};
    const source = fs.readFileSync(configPath, "utf8");
    const urlMatch = source.match(/url:\s*["']([^"']+)["']/) ||
        source.match(/SUPABASE_URL\s*=\s*["']([^"']+)["']/);
    const keyMatch = source.match(/publishableKey:\s*["']([^"']+)["']/) ||
        source.match(/anonKey:\s*["']([^"']+)["']/) ||
        source.match(/SUPABASE_ANON_KEY\s*=\s*["']([^"']+)["']/);
    return {
        url: urlMatch ? urlMatch[1] : "",
        key: keyMatch ? keyMatch[1] : ""
    };
}

function getSupabaseConfig() {
    const frontendConfig = readFrontendSupabaseConfig();
    const url = process.env.SUPABASE_URL || frontendConfig.url || "";
    const key = process.env.SUPABASE_SECRET_KEY ||
        process.env.SUPABASE_SERVICE_ROLE_KEY ||
        process.env.SUPABASE_SERVICE_KEY ||
        process.env.SUPABASE_ANON_KEY ||
        process.env.SUPABASE_PUBLISHABLE_KEY ||
        frontendConfig.key ||
        "";

    if (!url || !key) {
        const missing = [];
        if (!url) missing.push("SUPABASE_URL");
        if (!key) missing.push("SUPABASE_SERVICE_ROLE_KEY or SUPABASE_PUBLISHABLE_KEY");
        throw new Error("Missing Supabase server configuration: " + missing.join(", "));
    }

    return { url: url, key: key };
}

function getSupabaseJwtRole(key) {
    const parts = String(key || "").split(".");
    if (parts.length < 2) return "";
    try {
        const json = Buffer.from(parts[1], "base64url").toString("utf8");
        return String((JSON.parse(json) || {}).role || "");
    } catch (error) {
        return "";
    }
}

function isSupabaseServiceRoleKey(key) {
    const value = String(key || "");
    return value.indexOf("sb_secret_") === 0 || getSupabaseJwtRole(value) === "service_role";
}

function getEnvironmentStatus() {
    const supabase = getSupabaseConfig();
    const serviceRoleConfigured = Boolean(String(process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_KEY || "").trim());
    return {
        requiredAll: {
            SUPABASE_URL: Boolean(String(supabase.url || "").trim()),
            SUPABASE_SERVER_KEY: Boolean(String(supabase.key || "").trim())
        },
        diagnostics: {
            SUPABASE_SERVICE_ROLE_KEY: serviceRoleConfigured,
            SUPABASE_SERVICE_ROLE_CAPABLE: isSupabaseServiceRoleKey(supabase.key)
        },
        requiredProduction: {
            SESSION_SECRET: Boolean(String(process.env.SESSION_SECRET || "").trim()),
            PDF_ACCESS_SECRET: Boolean(String(process.env.PDF_ACCESS_SECRET || "").trim())
        },
        optional: {
            R2_BUCKET: Boolean(String(process.env.R2_BUCKET || "").trim()),
            R2_ENDPOINT: Boolean(String(process.env.R2_ENDPOINT || "").trim()),
            TURNSTILE_SECRET_KEY: Boolean(String(process.env.TURNSTILE_SECRET_KEY || "").trim()),
            OTP_SMS_ENDPOINT: Boolean(String(process.env.OTP_SMS_ENDPOINT || "").trim())
        }
    };
}

function getMissingRequiredEnv(status) {
    const envStatus = status || getEnvironmentStatus();
    const missing = [];
    Object.keys(envStatus.requiredAll).forEach(function (name) {
        if (!envStatus.requiredAll[name]) missing.push(name);
    });
    if (!envStatus.requiredProduction.PDF_ACCESS_SECRET && !envStatus.requiredProduction.SESSION_SECRET) {
        missing.push("PDF_ACCESS_SECRET or SESSION_SECRET");
    }
    if (IS_PRODUCTION && !envStatus.diagnostics.SUPABASE_SERVICE_ROLE_CAPABLE) {
        missing.push("SUPABASE_SERVICE_ROLE_KEY with service_role privileges");
    }
    return missing;
}

function validateSecurityEnvironment() {
    const status = getEnvironmentStatus();
    console.log("Security environment status", {
        supabaseUrlConfigured: status.requiredAll.SUPABASE_URL,
        supabaseServerKeyConfigured: status.requiredAll.SUPABASE_SERVER_KEY,
        supabaseServiceRoleConfigured: status.diagnostics.SUPABASE_SERVICE_ROLE_KEY,
        supabaseServiceRoleCapable: status.diagnostics.SUPABASE_SERVICE_ROLE_CAPABLE,
        sessionSecretConfigured: status.requiredProduction.SESSION_SECRET,
        pdfAccessSecretConfigured: status.requiredProduction.PDF_ACCESS_SECRET,
        turnstileConfigured: status.optional.TURNSTILE_SECRET_KEY,
        otpSmsConfigured: status.optional.OTP_SMS_ENDPOINT
    });
    const missing = getMissingRequiredEnv(status);
    if (!status.requiredProduction.SESSION_SECRET && !missing.includes("SESSION_SECRET")) {
        missing.push("SESSION_SECRET");
    }
    if (!missing.length) return;
    const message = "Missing required security environment variable(s): " + missing.join(", ") + ".";
    if (IS_PRODUCTION) {
        throw new Error(message);
    }
    console.warn(message + " Admin login tokens and PDF/material viewer tokens will not work until configured.");
}

async function migratePasswordHash(client, tableName, keyColumn, keyValue, password, storedPassword) {
    if (!password || isPasswordHash(storedPassword)) return;
    const payload = { password: hashPassword(password) };
    const result = await client.from(tableName).update(payload).eq(keyColumn, keyValue);
    if (result.error) throw result.error;
}

function getSessionSecret() {
    return String(process.env.SESSION_SECRET || "").trim();
}

function signAdminTokenPayload(payload) {
    const secret = getSessionSecret();
    if (!secret) {
        throw new Error("SESSION_SECRET is required for admin login.");
    }
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const signature = crypto.createHmac("sha256", secret).update(body).digest("base64url");
    return ADMIN_TOKEN_PREFIX + body + "." + signature;
}

function verifySignedAdminToken(token) {
    const value = String(token || "").trim();
    if (!value.startsWith(ADMIN_TOKEN_PREFIX)) return null;
    const raw = value.slice(ADMIN_TOKEN_PREFIX.length);
    const parts = raw.split(".");
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
    const secret = getSessionSecret();
    if (!secret) return null;
    const expected = crypto.createHmac("sha256", secret).update(parts[0]).digest("base64url");
    if (!timingSafeEqualString(expected, parts[1])) return null;
    try {
        const payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8")) || {};
        if (payload.type !== "admin" || !payload.adminId || Number(payload.expiresAt || 0) <= Date.now()) {
            return null;
        }
        return {
            token: value,
            adminId: String(payload.adminId || ""),
            expiresAt: Number(payload.expiresAt || 0),
            role: payload.role || "admin",
            institute_id: payload.institute_id || null,
            full_name: payload.full_name || ""
        };
    } catch (error) {
        return null;
    }
}

function createAdminToken(admin) {
    const record = {
        type: "admin",
        adminId: String(admin.username || ""),
        expiresAt: Date.now() + ADMIN_SESSION_TTL_MS,
        role: admin.role || "admin",
        institute_id: admin.institute_id || null,
        full_name: admin.full_name || ""
    };
    const token = signAdminTokenPayload(record);
    ADMIN_SESSIONS.set(token, {
        adminId: record.adminId,
        expiresAt: record.expiresAt,
        role: record.role,
        institute_id: record.institute_id,
        full_name: record.full_name
    });
    return token;
}

function getAdminTokenRecord(request) {
    const token = String(request.get("x-admin-token") || request.get("authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return null;
    const signedRecord = verifySignedAdminToken(token);
    if (signedRecord) return signedRecord;
    const record = ADMIN_SESSIONS.get(token);
    if (!record) return null;
    if (record.expiresAt <= Date.now()) {
        ADMIN_SESSIONS.delete(token);
        return null;
    }
    record.expiresAt = Date.now() + ADMIN_SESSION_TTL_MS;
    return Object.assign({ token: token }, record);
}

function getSupabaseClient() {
    const config = getSupabaseConfig();
    return createClient(config.url, config.key, {
        auth: {
            persistSession: false,
            autoRefreshToken: false
        }
    });
}

function slugPart(value) {
    return String(value || "general").trim()
        .replace(/[\\\/]+/g, "-")
        .replace(/[^a-zA-Z0-9._ -]+/g, "-")
        .replace(/\s+/g, "-")
        .replace(/^-+|-+$/g, "") || "general";
}

function parseCourseIds(value, fallback) {
    if (Array.isArray(value)) return value.map(String).filter(Boolean);
    if (!value) return fallback ? [String(fallback)] : [];
    try {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
    } catch (error) {
        // Plain comma-separated form values are accepted below.
    }
    return String(value).split(",").map(function (item) {
        return item.trim();
    }).filter(Boolean);
}

function buildObjectKey(courseId, subject, originalName) {
    const timestamp = Date.now();
    const random = crypto.randomBytes(4).toString("hex");
    const baseName = String(originalName || "material.pdf").replace(/\.[^/.]+$/, "");
    return [
        String(courseId || "").trim(),
        slugPart(subject),
        timestamp + "-" + random + "-" + slugPart(baseName) + ".pdf"
    ].join("/");
}

function validateMaterialRequest(body, file) {
    const title = String(body.title || "").trim();
    const subject = String(body.subject || "").trim();
    const chapter = String(body.chapter || "").trim();
    const uploadedBy = String(body.uploaded_by || body.uploadedBy || "admin").trim();
    const primaryCourseId = String(body.course_id || body.courseId || body.primary_course_id || "").trim();
    const courseIds = parseCourseIds(body.course_ids || body.courseIds, primaryCourseId);

    function uploadError(message, statusCode) {
        const error = new Error(message);
        error.statusCode = statusCode || 400;
        return error;
    }

    if (!title) throw uploadError("Title is required.", 400);
    if (!subject) throw uploadError("Subject is required.", 400);
    if (!courseIds.length) throw uploadError("At least one course UUID is required.", 400);
    if (!file) throw uploadError("PDF file is required.", 400);
    if (file.size > MAX_PDF_SIZE) throw uploadError("PDF must be 200 MB or smaller.", 413);
    if (file.mimetype && file.mimetype !== "application/pdf") throw uploadError("Only PDF files are allowed.", 415);
    if (!/\.pdf$/i.test(file.originalname || "") && file.mimetype !== "application/pdf") {
        throw uploadError("Only PDF files are allowed.", 415);
    }
    const signature = file.buffer && file.buffer.slice ? file.buffer.slice(0, 5).toString("utf8") : "";
    if (signature !== "%PDF-") {
        throw uploadError("Uploaded file is not a valid PDF.", 415);
    }

    return {
        noteId: String(body.note_id || body.noteId || "").trim(),
        title: title,
        subject: subject,
        chapter: chapter,
        uploadedBy: uploadedBy,
        originalFilename: String(body.original_filename || body.originalFilename || file.originalname || "").trim(),
        courseIds: courseIds,
        primaryCourseId: courseIds[0]
    };
}

function getUnknownColumn(error) {
    const message = String(error && error.message || "");
    const postgresMatch = message.match(/column [^.]+\.([a-zA-Z0-9_]+) does not exist/);
    if (postgresMatch) return postgresMatch[1];
    const postgrestMatch = message.match(/Could not find the '([^']+)' column/i);
    return postgrestMatch ? postgrestMatch[1] : "";
}

async function runNoteWriteWithFallback(action, payload) {
    const nextPayload = Object.assign({}, payload);
    let lastResult = null;
    for (let attempts = 0; attempts < 12; attempts += 1) {
        lastResult = await action(nextPayload);
        if (!lastResult.error) return lastResult;
        if (lastResult.error.code !== "42703" && lastResult.error.code !== "PGRST204") break;
        const column = getUnknownColumn(lastResult.error);
        if (!column || !Object.prototype.hasOwnProperty.call(nextPayload, column)) break;
        delete nextPayload[column];
    }
    return lastResult;
}

async function syncMaterialCourses(client, noteId, courseIds) {
    await client.from("material_courses").delete().eq("note_id", noteId);
    const rows = courseIds.map(function (courseId) {
        return { note_id: noteId, course_id: courseId };
    });
    const result = await client.from("material_courses").insert(rows);
    if (result.error) throw result.error;
}

async function updateNoteRecord(client, noteId, payload) {
    const withProvider = Object.assign({}, payload, { storage_provider: "r2" });
    const result = await runNoteWriteWithFallback(function (nextPayload) {
        return client.from("notes").update(nextPayload).eq("id", noteId);
    }, withProvider);
    if (result.error) throw result.error;
    return result;
}

async function insertNoteRecord(client, payload) {
    const withProvider = Object.assign({}, payload, { storage_provider: "r2" });
    const result = await runNoteWriteWithFallback(function (nextPayload) {
        return client.from("notes").insert([nextPayload]).select("id").single();
    }, withProvider);
    if (result.error) throw result.error;
    return result;
}

function sendError(response, error, statusCode) {
    const requestId = crypto.randomUUID();
    const details = serializeR2Error(error);
    console.error("Error details", {
        requestId: requestId,
        name: details.name,
        message: details.message,
        code: details.code,
        status: details.status,
        stack: details.stack,
        metadata: details.metadata
    });
    response.status(statusCode || 500).json({
        success: false,
        message: "Request could not be completed. Please try again or contact support.",
        request_id: requestId
    });
}

function sendApiError(response, statusCode, message, error, context) {
    const requestId = crypto.randomUUID();
    const details = error ? serializeR2Error(error) : {};
    console.error("API error", {
        requestId: requestId,
        message: message,
        context: context || {},
        error: details
    });
    response.status(statusCode || 500).json({
        success: false,
        message: message,
        error: message,
        request_id: requestId
    });
}

function getStudentAuthFromRequest(request) {
    return {
        studentId: String(request.get("x-student-id") || request.query.student_id || "").trim(),
        sessionToken: String(request.get("x-session-token") || request.get("authorization") || "").replace(/^Bearer\s+/i, "").trim()
    };
}

function getStudentTokens(student) {
    return [student && student.session_token, student && student.session_id, student && student.sessionId]
        .map(function (value) { return String(value || "").trim(); })
        .filter(Boolean);
}

function isActiveStudent(student) {
    const accountStatus = String(student && (student.account_status || student.status || "active")).trim().toLowerCase();
    return !["blocked", "inactive", "suspended", "disabled"].includes(accountStatus);
}

function isDisabledStudent(student) {
    const accountStatus = String(student && (student.account_status || student.status || "active")).trim().toLowerCase();
    return ["inactive", "suspended", "disabled"].includes(accountStatus);
}

function todayDateString() {
    return new Date().toISOString().slice(0, 10);
}

function normalizeStudentAccountStatus(value) {
    const status = String(value || "active").trim().toLowerCase();
    if (["blocked", "inactive", "suspended", "disabled"].includes(status)) return status;
    return "active";
}

function normalizeStudentFeeStatus(value) {
    const status = String(value || "").trim().toLowerCase();
    if (status === "paid") return "paid";
    return "due";
}

function normalizeEmiStatusValue(value) {
    const status = String(value || "pending").trim().toLowerCase();
    if (status === "paid" || status === "overdue") return status;
    return "pending";
}

async function syncStudentOverdueStatus(client, student) {
    if (!student || !student.id) return student;
    const studentId = String(student.id || "").trim();
    const today = todayDateString();
    const emiResult = await client
        .from("emis")
        .select(EMI_COLUMNS)
        .eq("student_id", studentId)
        .neq("status", "paid")
        .order("due_date", { ascending: true });
    if (emiResult.error) throw emiResult.error;

    const rows = emiResult.data || [];
    const overdueRows = rows.filter(function (emi) {
        const dueDate = String(emi.due_date || "").slice(0, 10);
        return dueDate && dueDate < today;
    });
    const needsOverdueUpdate = overdueRows.filter(function (emi) {
        return normalizeEmiStatusValue(emi.status) !== "overdue";
    });
    if (needsOverdueUpdate.length) {
        const updateResults = await Promise.all(needsOverdueUpdate.map(function (emi) {
            return client.from("emis").update({ status: "overdue" }).eq("id", emi.id);
        }));
        const failed = updateResults.find(function (result) { return result.error; });
        if (failed && failed.error) throw failed.error;
    }

    const currentAccountStatus = normalizeStudentAccountStatus(student.account_status);
    const isDisabled = ["disabled", "inactive", "suspended"].includes(currentAccountStatus);
    const shouldBlock = !isDisabled && overdueRows.length > 0;
    const nextAccountStatus = isDisabled ? currentAccountStatus : (shouldBlock ? "blocked" : "active");
    const nextFeesStatus = shouldBlock ? "due" : "paid";
    const nextDueDate = overdueRows.length
        ? String(overdueRows[0].due_date || "").slice(0, 10)
        : (rows[0] && rows[0].due_date ? String(rows[0].due_date).slice(0, 10) : (student.due_date || null));
    const nextPaymentNote = shouldBlock ? "Overdue EMI pending" : (student.payment_note || null);

    if (
        normalizeStudentAccountStatus(student.account_status) !== nextAccountStatus ||
        normalizeStudentFeeStatus(student.fees_status) !== normalizeStudentFeeStatus(nextFeesStatus) ||
        String(student.due_date || "") !== String(nextDueDate || "") ||
        String(student.payment_note || "") !== String(nextPaymentNote || "")
    ) {
        const updateResult = await client
            .from("students")
            .update({
                account_status: nextAccountStatus,
                fees_status: nextFeesStatus,
                due_date: nextDueDate || null,
                payment_note: nextPaymentNote
            })
            .eq("id", studentId)
            .select(STUDENT_COLUMNS)
            .single();
        if (updateResult.error) throw updateResult.error;
        return updateResult.data || Object.assign({}, student, {
            account_status: nextAccountStatus,
            fees_status: nextFeesStatus,
            due_date: nextDueDate,
            payment_note: nextPaymentNote
        });
    }

    return Object.assign({}, student, {
        account_status: nextAccountStatus,
        fees_status: nextFeesStatus,
        due_date: nextDueDate,
        payment_note: nextPaymentNote
    });
}

async function syncAllOverdueEmis(client) {
    const today = todayDateString();
    const result = await client
        .from("emis")
        .select(EMI_COLUMNS)
        .neq("status", "paid")
        .lt("due_date", today)
        .limit(1000);
    if (result.error) throw result.error;
    const rows = result.data || [];
    const overdueStudentIds = Array.from(new Set(rows.map(function (emi) {
        return String(emi.student_id || "").trim();
    }).filter(Boolean)));
    const pendingRows = rows.filter(function (emi) {
        return normalizeEmiStatusValue(emi.status) !== "overdue";
    });
    if (pendingRows.length) {
        const updateResults = await Promise.all(pendingRows.map(function (emi) {
            return client.from("emis").update({ status: "overdue" }).eq("id", emi.id);
        }));
        const failed = updateResults.find(function (item) { return item.error; });
        if (failed && failed.error) throw failed.error;
    }
    if (overdueStudentIds.length) {
        const studentsResult = await client
            .from("students")
            .select(STUDENT_COLUMNS)
            .in("id", overdueStudentIds);
        if (studentsResult.error) throw studentsResult.error;
        const students = studentsResult.data || [];
        const blockResults = await Promise.all(students.map(function (student) {
            return syncStudentOverdueStatus(client, student);
        }));
        return { emisUpdated: pendingRows.length, studentsChecked: blockResults.length };
    }
    return { emisUpdated: 0, studentsChecked: 0 };
}

function slugifyCourse(value) {
    return String(value || "")
        .trim()
        .toLowerCase()
        .replace(/&/g, " and ")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "");
}

function isValidCourseSlug(value) {
    return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(value || "").trim());
}

function firstValue(row, keys) {
    for (const key of keys) {
        if (row && row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== "") {
            return row[key];
        }
    }
    return "";
}

function asArray(value) {
    if (Array.isArray(value)) return value.filter(Boolean);
    if (value && typeof value === "object") return Object.values(value).filter(Boolean);
    if (typeof value !== "string") return [];
    const trimmed = value.trim();
    if (!trimmed) return [];
    try {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) return parsed.filter(Boolean);
    } catch (error) {
        // Plain-text descriptions are expected in the current production schema.
    }
    return trimmed.split(/\r?\n|;/).map(function (item) { return item.trim(); }).filter(Boolean);
}

function shortDescription(text) {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    if (!clean) return "";
    return clean.length > 168 ? clean.slice(0, 165).replace(/\s+\S*$/, "") + "..." : clean;
}

function courseCategoryFromRow(row) {
    const explicit = firstValue(row, ["category_name", "category", "course_category", "type"]);
    if (explicit) return String(explicit);
    const title = String(firstValue(row, ["course_name", "title", "name"]) || "").toLowerCase();
    if (/(railway|ssc|bank|loco|group d|gd|defence)/.test(title)) return "Central Government Exams";
    if (/(reet|bstc|ptet|teacher|teaching|ecce)/.test(title)) return "Teaching Exams";
    if (/(patwari|police|ldc|vdo|rajasthan|jail)/.test(title)) return "Rajasthan Government Exams";
    if (/(hindi typing|english typing|computer basics|rscit|rs-cit|ccc|office management|advanced excel)/.test(title)) return "Basic Skill Programs";
    if (/(dca|ddeo|dwd|ditgit|ddi|dcis|dcfa|rscfa|rs-cfa)/.test(title)) return "Diploma Programs";
    if (/(adfa|adca|adom|adch|adns|adwd|adda|adfd)/.test(title)) return "Advanced Diploma Programs";
    return "Skill Courses";
}

function normalizeCourse(row) {
    const title = String(firstValue(row, ["title", "course_title", "course_name", "name"]) || "Course");
    const description = String(firstValue(row, ["overview", "long_description", "description", "short_description"]) || "");
    const price = firstValue(row, ["sale_price", "price", "total_fee", "fee", "course_fee"]);
    const duration = firstValue(row, ["duration_text", "duration", "course_duration"]);
    const lessons = Number(firstValue(row, ["total_lessons", "lessons_count", "lesson_count"]) || 0);
    const quizzes = Number(firstValue(row, ["total_quizzes", "quizzes_count", "quiz_count"]) || 0);
    const students = Number(firstValue(row, ["total_students", "students_count", "enrolled_students"]) || 0);
    return {
        id: row.id,
        slug: String(firstValue(row, ["slug", "course_slug"]) || slugifyCourse(title)),
        title: title,
        category: courseCategoryFromRow(row),
        instructor: String(firstValue(row, ["instructor_name", "teacher_name", "faculty_name"]) || "Admin"),
        imageUrl: String(firstValue(row, ["image_url", "thumbnail_url", "banner_url", "course_image"]) || ""),
        duration: String(duration || ""),
        level: String(firstValue(row, ["level", "course_level"]) || "All Levels"),
        lessons: Number.isFinite(lessons) ? lessons : 0,
        quizzes: Number.isFinite(quizzes) ? quizzes : 0,
        students: Number.isFinite(students) ? students : 0,
        price: price === "" ? null : Number(price),
        rating: Number(firstValue(row, ["rating", "average_rating"]) || 0),
        reviewCount: Number(firstValue(row, ["review_count", "reviews_count"]) || 0),
        overview: description,
        shortDescription: shortDescription(firstValue(row, ["short_description", "description", "overview"])),
        highlights: asArray(firstValue(row, ["highlights", "course_highlights", "learning_outcomes", "outcomes"])),
        curriculum: asArray(firstValue(row, ["curriculum", "syllabus", "modules"])),
        faqs: asArray(firstValue(row, ["faqs", "faq"])),
        requirements: asArray(firstValue(row, ["requirements", "eligibility"])),
        raw: row
    };
}

async function loadPublicCourseRows(client) {
    const result = await client.from("courses").select("*").limit(500);
    if (result.error) throw result.error;
    return result.data || [];
}

function catalogCourseRows() {
    return PUBLIC_COURSE_CATALOG.map(function (course) {
        return {
            id: "catalog-" + course.slug,
            course_name: course.title,
            duration: course.duration,
            total_fee: course.price,
            description: course.description,
            category: course.category,
            slug: course.slug,
            aliases: course.aliases || []
        };
    });
}

function courseMatchesSlug(course, slug) {
    const raw = course.raw || {};
    const aliases = Array.isArray(raw.aliases) ? raw.aliases : [];
    return course.slug === slug || slugifyCourse(course.title) === slug || aliases.includes(slug);
}

function mergeCatalogCourses(databaseRows) {
    const bySlug = new Map();
    catalogCourseRows().map(normalizeCourse).forEach(function (course) {
        bySlug.set(course.slug, course);
        (course.raw.aliases || []).forEach(function (alias) { bySlug.set(alias, course); });
    });
    (databaseRows || []).map(normalizeCourse).forEach(function (course) {
        const known = PUBLIC_COURSE_CATALOG.find(function (item) {
            return item.slug === course.slug || (item.aliases || []).includes(course.slug) || slugifyCourse(item.title) === course.slug;
        });
        if (known) {
            course.slug = known.slug;
            course.category = known.category;
            course.raw.aliases = known.aliases || [];
        }
        bySlug.set(course.slug, course);
        (course.raw.aliases || []).forEach(function (alias) { bySlug.set(alias, course); });
    });
    const unique = [];
    const seenIds = new Set();
    Array.from(bySlug.values()).forEach(function (course) {
        const key = course.id || course.slug;
        if (seenIds.has(key)) return;
        seenIds.add(key);
        unique.push(course);
    });
    return unique.sort(function (a, b) { return a.title.localeCompare(b.title); });
}

async function findPublicCourseBySlug(client, slug) {
    const rows = await loadPublicCourseRows(client);
    const normalized = mergeCatalogCourses(rows);
    const course = normalized.find(function (item) {
        return courseMatchesSlug(item, slug);
    });
    return { course: course || null, courses: normalized };
}

function buildCategoryCounts(courses) {
    const counts = new Map();
    courses.forEach(function (course) {
        const name = course.category || "Courses";
        counts.set(name, (counts.get(name) || 0) + 1);
    });
    return Array.from(counts.entries()).map(function (entry) {
        return { name: entry[0], count: entry[1], slug: slugifyCourse(entry[0]) };
    }).sort(function (a, b) { return a.name.localeCompare(b.name); });
}

function publicPageNotFound(response) {
    response.status(404).sendFile(path.join(__dirname, "public-page.html"));
}

function findService(slug) {
    return PUBLIC_SERVICES.find(function (service) { return service.slug === slug; }) || null;
}

function categoryBySlug(collection, slug) {
    return collection.find(function (category) { return category.slug === slug; }) || null;
}

function coursesForCategory(courses, categoryTitle) {
    return courses.filter(function (course) { return course.category === categoryTitle; });
}

function formString(value, maxLength) {
    return String(value || "")
        .replace(/[<>]/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, maxLength || 300);
}

function normalizeKey(value) {
    return String(value || "").trim().toLowerCase();
}

const PUBLIC_FORM_RATE_LIMIT = new Map();
function rateLimitPublicForm(request, bucket, maxCount, windowMs) {
    const ip = String(request.ip || request.get("x-forwarded-for") || "local").split(",")[0].trim();
    const key = [bucket || "form", ip].join(":");
    const now = Date.now();
    const limitWindow = windowMs || 10 * 60 * 1000;
    const current = PUBLIC_FORM_RATE_LIMIT.get(key) || [];
    const recent = current.filter(function (time) { return now - time < limitWindow; });
    recent.push(now);
    PUBLIC_FORM_RATE_LIMIT.set(key, recent);
    return recent.length <= (maxCount || 5);
}

function cleanupOtpStores() {
    const now = Date.now();
    OTP_CHALLENGES.forEach(function (entry, key) {
        if (!entry || entry.expiresAt < now) OTP_CHALLENGES.delete(key);
    });
    OTP_VERIFIED_TOKENS.forEach(function (entry, key) {
        if (!entry || entry.expiresAt < now) OTP_VERIFIED_TOKENS.delete(key);
    });
}

function createOtpHash(otp, salt) {
    return crypto.createHash("sha256").update(String(otp) + ":" + String(salt)).digest("hex");
}

async function sendOtpMessage(mobile, otp) {
    const endpoint = String(process.env.OTP_SMS_ENDPOINT || "").trim();
    const devMode = process.env.OTP_DEV_MODE === "true" && process.env.NODE_ENV !== "production";
    const message = String(process.env.OTP_SMS_TEMPLATE || "Your Vinayak Academy enquiry OTP is {{otp}}. It expires in 5 minutes.").replace(/\{\{otp\}\}/g, otp);

    if (!endpoint) {
        if (devMode) {
            console.log("Development OTP for " + mobile + ": " + otp);
            return { delivered: true, mode: "development" };
        }
        throw new Error("OTP SMS provider is not configured.");
    }
    if (typeof fetch !== "function") {
        throw new Error("Server fetch API is not available for OTP SMS delivery.");
    }

    const headers = { "Content-Type": "application/json", "Accept": "application/json" };
    const authHeader = String(process.env.OTP_SMS_AUTH_HEADER || "").trim();
    const authValue = String(process.env.OTP_SMS_AUTH_VALUE || "").trim();
    if (authHeader && authValue) headers[authHeader] = authValue;

    const result = await fetch(endpoint, {
        method: String(process.env.OTP_SMS_METHOD || "POST").toUpperCase(),
        headers: headers,
        body: JSON.stringify({ mobile: mobile, phone: mobile, to: mobile, otp: otp, message: message })
    });
    if (!result.ok) {
        throw new Error("OTP SMS provider rejected the request.");
    }
    return { delivered: true, mode: "provider" };
}

function hasVerifiedMobileToken(mobile, token) {
    cleanupOtpStores();
    const cleanMobile = normalizePhone(mobile);
    const entry = OTP_VERIFIED_TOKENS.get(String(token || ""));
    return Boolean(entry && entry.mobile === cleanMobile && entry.expiresAt >= Date.now());
}

function consumeVerifiedMobileToken(mobile, token) {
    if (!hasVerifiedMobileToken(mobile, token)) return false;
    OTP_VERIFIED_TOKENS.delete(String(token || ""));
    return true;
}

async function verifyTurnstileToken(token, request) {
    const secret = String(process.env.TURNSTILE_SECRET_KEY || "").trim();
    if (!secret) return { checked: false, ok: true };
    if (!token) return { checked: true, ok: false };
    if (typeof fetch !== "function") throw new Error("Server fetch API is not available for CAPTCHA verification.");
    const form = new URLSearchParams();
    form.set("secret", secret);
    form.set("response", String(token));
    form.set("remoteip", String(request.ip || "").split(",")[0]);
    const result = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString()
    });
    const payload = await result.json().catch(function () { return {}; });
    return { checked: true, ok: Boolean(payload.success) };
}

async function insertEnquiryWithFallback(client, payload) {
    const nextPayload = Object.assign({}, payload);
    let lastResult = null;
    for (let attempts = 0; attempts < 8; attempts += 1) {
        lastResult = await client.from("enquiries").insert([nextPayload]).select("id, enquiry_number").single();
        if (!lastResult.error) return lastResult;
        if (lastResult.error.code !== "42703" && lastResult.error.code !== "PGRST204") break;
        const column = getUnknownColumn(lastResult.error);
        if (!column || !Object.prototype.hasOwnProperty.call(nextPayload, column)) break;
        delete nextPayload[column];
    }
    return lastResult;
}

async function insertStudentWithFallback(client, payload) {
    const nextPayload = Object.assign({}, payload);
    let lastResult = null;
    for (let attempts = 0; attempts < 10; attempts += 1) {
        lastResult = await client.from("students").insert([nextPayload]).select("id").single();
        if (!lastResult.error) return lastResult;
        if (lastResult.error.code !== "42703" && lastResult.error.code !== "PGRST204") break;
        const column = getUnknownColumn(lastResult.error);
        if (!column || !Object.prototype.hasOwnProperty.call(nextPayload, column)) break;
        delete nextPayload[column];
    }
    return lastResult;
}

async function updateEnquiryWithFallback(client, id, payload, selectColumns) {
    const nextPayload = Object.assign({}, payload);
    let lastResult = null;
    for (let attempts = 0; attempts < 14; attempts += 1) {
        lastResult = await client.from("enquiries").update(nextPayload).eq("id", id).select(selectColumns || ENQUIRY_SELECT_COLUMNS).single();
        if (!lastResult.error) return lastResult;
        if (lastResult.error.code !== "42703" && lastResult.error.code !== "PGRST204") break;
        const column = getUnknownColumn(lastResult.error);
        if (!column || !Object.prototype.hasOwnProperty.call(nextPayload, column)) break;
        delete nextPayload[column];
    }
    return lastResult;
}

function generateStrongTemporaryPassword() {
    const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    const lower = "abcdefghijkmnopqrstuvwxyz";
    const digits = "23456789";
    const safe = "@#$";
    const all = upper + lower + digits + safe;
    const pick = function (chars) {
        return chars[crypto.randomInt(0, chars.length)];
    };
    const required = [pick(upper), pick(lower), pick(digits), pick(safe)];
    while (required.length < 12) required.push(pick(all));
    for (let index = required.length - 1; index > 0; index -= 1) {
        const swap = crypto.randomInt(0, index + 1);
        const value = required[index];
        required[index] = required[swap];
        required[swap] = value;
    }
    return required.join("");
}

function buildCredentialMessage(studentName, studentId, password, courseName) {
    return [
        "Hello " + (studentName || "Student") + ",",
        "",
        "Your admission at Vinayak Academy & IT Solution has been approved.",
        "",
        "Course: " + (courseName || "-"),
        "",
        "Student ID: " + studentId,
        "Temporary Password: " + password,
        "",
        "Login using the Student Login option on our website.",
        "",
        "For security, please change your password after your first login.",
        "",
        "Vinayak Academy & IT Solution"
    ].join("\n");
}

function buildRejectionMessage(studentName, courseName, reason) {
    return [
        "Hello " + (studentName || "Student") + ",",
        "",
        "Your application for " + (courseName || "your selected course") + " at Vinayak Academy & IT Solution has been reviewed.",
        "",
        "Unfortunately, your application could not be approved at this time.",
        "",
        "Reason:",
        reason || "Please contact our team for further information.",
        "",
        "For further information, you may contact our team.",
        "",
        "Vinayak Academy & IT Solution"
    ].join("\n");
}

function buildPendingAdmissionMessage(studentName, courseName) {
    return [
        "Hello " + (studentName || "Student") + ",",
        "",
        "We have received your application for " + (courseName || "your selected course") + ".",
        "",
        "Your application is currently under review.",
        "",
        "Vinayak Academy & IT Solution"
    ].join("\n");
}

function normalizeWhatsAppNumber(phone) {
    const digits = String(phone || "").replace(/\D/g, "");
    if (!digits) return "";
    const lastTen = digits.slice(-10);
    if (!/^[6-9]\d{9}$/.test(lastTen)) return "";
    return "91" + lastTen;
}

async function findExistingStudentAccount(client, mobile, email) {
    const phone = normalizePhone(mobile);
    if (phone) {
        const mobileResult = await client
            .from("students")
            .select(STUDENT_ADMIN_COLUMNS)
            .eq("mobile", phone)
            .limit(1);
        if (mobileResult.error) throw mobileResult.error;
        if (mobileResult.data && mobileResult.data.length) return mobileResult.data[0];
    }
    if (email) {
        const emailResult = await client
            .from("students")
            .select(STUDENT_ADMIN_COLUMNS)
            .eq("email", email)
            .limit(1);
        if (emailResult.error) throw emailResult.error;
        if (emailResult.data && emailResult.data.length) return emailResult.data[0];
    }
    return null;
}

async function findStudentById(client, studentId) {
    const result = await client
        .from("students")
        .select(STUDENT_ADMIN_COLUMNS)
        .eq("id", studentId)
        .limit(1);
    if (result.error) throw result.error;
    return result.data && result.data[0] ? result.data[0] : null;
}

function getCourseDbId(course) {
    return /^[0-9a-f-]{36}$/i.test(String(course && course.id || "")) ? course.id : null;
}

function studentHasCourseAccess(student, course) {
    if (!student || !course) return false;
    const expectedCourseId = getCourseDbId(course);
    const studentCourseId = String(student.course_id || "").trim();
    const studentCourseName = normalizeKey(student.course || "");
    return Boolean(
        (expectedCourseId && studentCourseId === String(expectedCourseId)) ||
        (course.title && studentCourseName === normalizeKey(course.title))
    );
}

function shapeApprovedStudent(application, student, course) {
    const accountStatus = String(student.account_status || "active").toLowerCase();
    const hasAccess = studentHasCourseAccess(student, course || { id: application.course_id, title: application.course_name_snapshot });
    return {
        student_id: student.id,
        student_name: student.name || student.student_name || application.name || "",
        guardian_name: student.father_name || application.father_guardian_name || "",
        mobile: student.mobile || application.phone || "",
        alternate_mobile: student.alternate_mobile || application.alternate_phone || "",
        email: student.email || application.email || "",
        address: student.address || [application.address, application.city, application.state, application.pin_code].filter(Boolean).join(", "),
        course: student.course || application.course_name_snapshot || "",
        course_id: student.course_id || application.course_id || "",
        batch_id: student.batch_id || "",
        batch: student.batch || "",
        application_id: application.id,
        application_number: application.enquiry_number || "",
        applied_at: application.created_at || "",
        approval_date: application.approved_at || application.accepted_at || "",
        approved_by: application.approved_by || application.accepted_by || "",
        learning_mode: application.preferred_learning_mode || "",
        course_start_date: student.admission_date || "",
        course_end_date: application.course_end_date || "",
        enrolment_date: student.admission_date || student.created_at || "",
        account_status: accountStatus,
        course_access_status: hasAccess && accountStatus === "active" ? "active" : "inactive",
        created_at: student.created_at || ""
    };
}

async function getPublicBatches(client, courseId) {
    let query = client
        .from("batches")
        .select("id, course_id, batch_name, timing, status")
        .order("batch_name", { ascending: true });
    if (courseId) query = query.eq("course_id", courseId);
    const result = await query.limit(500);
    if (result.error) throw result.error;
    return (result.data || []).filter(function (batch) {
        return String(batch.status || "Active").toLowerCase() !== "inactive";
    });
}

async function generateUniqueStudentId(client) {
    for (let attempt = 0; attempt < 8; attempt += 1) {
        const studentId = generatePublicStudentId();
        const existing = await client.from("students").select("id").eq("id", studentId).limit(1);
        if (existing.error) throw existing.error;
        if (!existing.data || !existing.data.length) return studentId;
    }
    return "VA" + Date.now();
}

function getAdminAuthFromRequest(request) {
    return {
        adminId: formString(request.get("x-admin-id") || "", 120),
        password: String(request.get("x-admin-password") || ""),
        tokenRecord: getAdminTokenRecord(request)
    };
}

async function requireAdmin(request, response) {
    const auth = getAdminAuthFromRequest(request);
    if (auth.tokenRecord && auth.tokenRecord.adminId) {
        return {
            username: auth.tokenRecord.adminId,
            role: auth.tokenRecord.role || "admin",
            institute_id: auth.tokenRecord.institute_id,
            full_name: auth.tokenRecord.full_name || ""
        };
    }
    if (!auth.adminId || !auth.password) {
        const studentId = formString(request.get("x-student-id") || "", 120);
        const studentToken = String(request.get("x-session-token") || "");
        if (studentId || studentToken) {
            response.status(403).json({ success: false, message: "Admin access denied." });
            return null;
        }
        response.status(401).json({ success: false, message: "Admin authentication required." });
        return null;
    }
    const client = getSupabaseClient();
    const result = await client
        .from("admins")
        .select("username, password, role, institute_id, account_status, status, full_name")
        .eq("username", auth.adminId)
        .limit(1);
    if (result.error) throw result.error;
    const admin = result.data && result.data[0];
    const status = String(admin && (admin.account_status || admin.status || "active")).toLowerCase();
    if (!admin || !verifyPassword(auth.password, admin.password) || ["blocked", "disabled", "inactive", "suspended"].includes(status)) {
        response.status(403).json({ success: false, message: "Admin access denied." });
        return null;
    }
    await migratePasswordHash(client, "admins", "username", admin.username, auth.password, admin.password);
    return admin;
}

async function requireAdminMiddleware(request, response, next) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        request.admin = admin;
        next();
    } catch (error) {
        sendApiError(response, 500, error.message || "Admin authentication failed.", error);
    }
}

function isIndianMobile(value) {
    return /^[6-9]\d{9}$/.test(String(value || "").replace(/\D/g, "").slice(-10));
}

function normalizePhone(value) {
    const digits = String(value || "").replace(/\D/g, "");
    return digits.length >= 10 ? digits.slice(-10) : digits;
}

function isValidEmail(value) {
    const email = String(value || "").trim();
    return !email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidDateInput(value) {
    const text = String(value || "").trim();
    if (!text) return true;
    const date = new Date(text + "T00:00:00");
    return !Number.isNaN(date.getTime()) && date <= new Date();
}

async function resolvePublicCourse(client, value) {
    const needle = String(value || "").trim();
    if (!needle) return null;
    const rows = await loadPublicCourseRows(client);
    const courses = mergeCatalogCourses(rows);
    return courses.find(function (course) {
        return String(course.id) === needle ||
            course.slug === slugifyCourse(needle) ||
            normalizeKey(course.title) === normalizeKey(needle);
    }) || null;
}

async function generateEnquiryNumber(client) {
    const year = new Date().getFullYear();
    for (let attempt = 0; attempt < 5; attempt += 1) {
        const suffix = String(Date.now()).slice(-6) + String(Math.floor(Math.random() * 100)).padStart(2, "0");
        const number = "VCA-ENQ-" + year + "-" + suffix;
        const existing = await client.from("enquiries").select("id").eq("enquiry_number", number).limit(1);
        if (existing.error) throw existing.error;
        if (!existing.data || !existing.data.length) return number;
    }
    return "VCA-ENQ-" + year + "-" + crypto.randomBytes(4).toString("hex").toUpperCase();
}

async function getStudentCourseIds(client, student) {
    const courseIds = [];
    const directCourseId = String(student && student.course_id || "").trim();
    if (directCourseId) courseIds.push(directCourseId);
    // The legacy students.course_id remains the primary course. Active
    // junction rows extend access without changing fees or the old schema.
    const enrollmentResult = await client
        .from("course_enrollments")
        .select("course_id")
        .eq("student_id", String(student && student.id || ""))
        .eq("status", "active");
    if (!enrollmentResult.error) {
        (enrollmentResult.data || []).forEach(function (row) {
            const id = String(row.course_id || "").trim();
            if (id && !courseIds.includes(id)) courseIds.push(id);
        });
    } else if (!['42P01', 'PGRST205', 'PGRST204'].includes(enrollmentResult.error.code)) {
        throw enrollmentResult.error;
    }
    const courseName = String(student && (student.course || student.course_name) || "").trim();
    if (!courseName) return courseIds;

    const result = await client
        .from("courses")
        .select("id, course_name")
        .eq("course_name", courseName);
    if (result.error) throw result.error;
    (result.data || []).forEach(function (course) {
        if (course.id && !courseIds.includes(String(course.id))) {
            courseIds.push(String(course.id));
        }
    });
    return courseIds;
}

async function getStudentCourses(client, student) {
    const ids = await getStudentCourseIds(client, student);
    if (!ids.length) return [];
    const result = await client.from("courses").select("id, course_name, duration, total_fee").in("id", ids);
    if (result.error) throw result.error;
    const order = new Map(ids.map(function (id, index) { return [String(id), index]; }));
    return (result.data || []).sort(function (a, b) { return order.get(String(a.id)) - order.get(String(b.id)); });
}

async function canAccessMaterial(client, note, courseIds) {
    if (!note || !courseIds || !courseIds.length) return false;
    if (courseIds.includes(String(note.course_id || ""))) return true;

    const result = await client
        .from("material_courses")
        .select("id")
        .eq("note_id", note.id)
        .in("course_id", courseIds)
        .limit(1);
    if (result.error) throw result.error;
    return Boolean(result.data && result.data.length);
}

async function selectNotes(client, queryBuilder) {
    let result = await queryBuilder(client
        .from("notes")
        .select("id, course_id, subject, chapter, title, original_filename, r2_key, file_path, file_size, mime_type, uploaded_by, uploaded_at, created_at, storage_provider"));
    if (result.error && (result.error.code === "42703" || result.error.code === "PGRST204")) {
        result = await queryBuilder(client
            .from("notes")
            .select("id, course_id, subject, title, created_at, file_path"));
    }
    if (result.error) throw result.error;
    return result.data || [];
}

function isR2MaterialRecord(note) {
    const provider = String(note && note.storage_provider || "").trim().toLowerCase();
    const key = String(note && (note.r2_key || note.file_path) || "").trim();
    if (provider && provider !== "r2") return false;
    if (!key || /^https?:\/\//i.test(key)) return false;
    return true;
}

const R2_EXISTENCE_CACHE_TTL_MS = 5 * 60 * 1000;
const r2ExistenceCache = new Map();

async function cachedFileExists(objectKey) {
    const key = String(objectKey || "").trim();
    if (!key) return false;
    const cached = r2ExistenceCache.get(key);
    const now = Date.now();
    if (cached && cached.expiresAt > now) return cached.exists;
    const exists = await fileExists(key);
    r2ExistenceCache.set(key, {
        exists: exists,
        expiresAt: now + R2_EXISTENCE_CACHE_TTL_MS
    });
    return exists;
}

async function filterExistingR2Materials(notes, options) {
    const verifyFiles = !(options && options.verifyFiles === false);
    const unique = {};
    const candidates = [];
    (notes || []).forEach(function (note) {
        const id = String(note && note.id || "");
        if (!id || unique[id] || !isR2MaterialRecord(note)) return;
        unique[id] = true;
        candidates.push({
            id: note.id,
            course_id: note.course_id,
            subject: note.subject,
            chapter: note.chapter || "",
            title: note.title,
            original_filename: note.original_filename || "",
            r2_key: note.r2_key || note.file_path,
            file_size: note.file_size || null,
            mime_type: note.mime_type || "application/pdf",
            uploaded_at: note.uploaded_at || note.created_at,
            created_at: note.created_at,
            storage_provider: "r2"
        });
    });
    if (!verifyFiles) {
        return candidates.sort(function (a, b) {
            return String(b.created_at || "").localeCompare(String(a.created_at || ""));
        });
    }

    const filtered = [];
    const concurrency = 8;
    let cursor = 0;
    let missingCount = 0;
    let failedCount = 0;
    let lastFailure = null;
    async function worker() {
        while (cursor < candidates.length) {
            const item = candidates[cursor];
            cursor += 1;
            try {
                if (await cachedFileExists(item.r2_key)) {
                    filtered.push(item);
                } else {
                    missingCount += 1;
                    console.warn("Skipping note because R2 object is missing", {
                        noteId: item.id,
                        bucket: getDiagnostics().bucket,
                        objectKey: item.r2_key
                    });
                }
            } catch (error) {
                failedCount += 1;
                lastFailure = {
                    noteId: item.id,
                    r2_key: item.r2_key,
                    error: serializeR2Error(error)
                };
            }
        }
    }
    await Promise.all(Array.from({ length: Math.min(concurrency, candidates.length) }, worker));
    if (missingCount || failedCount || process.env.DEBUG_R2_MATERIALS === "true") {
        console.warn("Study material R2 verification complete", {
            checked: candidates.length,
            returned: filtered.length,
            missingCount: missingCount,
            failedCount: failedCount,
            lastFailure: lastFailure
        });
    }
    return filtered.sort(function (a, b) {
        return String(b.created_at || "").localeCompare(String(a.created_at || ""));
    });
}

async function resolveAuthorizedMaterial(request, materialId) {
    const auth = getStudentAuthFromRequest(request);
    console.log("PDF retrieval step: material id received", {
        materialId: materialId
    });
    console.log("PDF retrieval step: student id received", {
        studentId: auth.studentId,
        hasSessionToken: Boolean(auth.sessionToken)
    });

    if (!materialId) {
        const error = new Error("Material id is required.");
        error.statusCode = 400;
        throw error;
    }
    if (!auth.studentId || !auth.sessionToken) {
        const error = new Error("Student session is required.");
        error.statusCode = 401;
        throw error;
    }

    const client = getSupabaseClient();
    console.log("PDF retrieval step: querying student", {
        studentId: auth.studentId
    });
    const studentResult = await client
        .from("students")
        .select(STUDENT_COLUMNS)
        .eq("id", auth.studentId)
        .limit(1);
    if (studentResult.error) throw studentResult.error;

    const student = studentResult.data && studentResult.data[0];
    console.log("PDF retrieval step: student query result", {
        found: Boolean(student),
        studentId: auth.studentId,
        accountStatus: student && (student.account_status || student.status || "active"),
        course: student && (student.course || student.course_name || ""),
        courseId: student && student.course_id
    });
    const tokens = getStudentTokens(student);
    if (!student || !tokens.includes(auth.sessionToken)) {
        const error = new Error("Invalid or expired student session.");
        error.statusCode = 401;
        error.context = { studentId: auth.studentId, materialId: materialId, tokenCount: tokens.length };
        throw error;
    }
    if (!isActiveStudent(student)) {
        const error = new Error("Your account is not active.");
        error.statusCode = 403;
        throw error;
    }

    console.log("PDF retrieval step: querying material", {
        materialId: materialId
    });
    let noteResult = await client
        .from("notes")
        .select("id, course_id, subject, title, r2_key, file_path")
        .eq("id", materialId)
        .limit(1);
    if (noteResult.error && (noteResult.error.code === "42703" || noteResult.error.code === "PGRST204")) {
        noteResult = await client
            .from("notes")
            .select("id, course_id, subject, title, file_path")
            .eq("id", materialId)
            .limit(1);
    }
    if (noteResult.error) throw noteResult.error;

    const note = noteResult.data && noteResult.data[0];
    console.log("PDF retrieval step: database query result", {
        found: Boolean(note),
        materialId: materialId,
        courseId: note && note.course_id,
        title: note && note.title,
        subject: note && note.subject
    });
    if (!note || !(note.r2_key || note.file_path)) {
        const error = new Error("Study material was not found.");
        error.statusCode = 404;
        throw error;
    }

    console.log("PDF retrieval step: file_path/object_key", {
        materialId: materialId,
        objectKey: note.r2_key || note.file_path
    });
    if (!isR2MaterialRecord(note)) {
        const error = new Error("This material has not been migrated to Cloudflare R2.");
        error.statusCode = 404;
        error.context = { materialId: materialId, objectKey: note.r2_key || note.file_path };
        throw error;
    }

    const studentCourseIds = await getStudentCourseIds(client, student);
    console.log("PDF retrieval step: verifying course access", {
        materialId: materialId,
        studentId: auth.studentId,
        noteCourseId: note.course_id,
        studentCourseIds: studentCourseIds
    });
    const allowed = await canAccessMaterial(client, note, studentCourseIds);
    if (!allowed) {
        const error = new Error("You do not have access to this material.");
        error.statusCode = 403;
        error.context = {
            studentId: auth.studentId,
            materialId: materialId,
            noteCourseId: note.course_id,
            studentCourseIds: studentCourseIds
        };
        throw error;
    }

    console.log("PDF retrieval step: verifying R2 object exists", {
        materialId: materialId,
        bucket: getDiagnostics().bucket,
        objectKey: note.r2_key || note.file_path
    });
    const exists = await cachedFileExists(note.r2_key || note.file_path);
    if (!exists) {
        const error = new Error("This PDF file is missing from Cloudflare R2. Please contact admin.");
        error.statusCode = 404;
        error.context = { materialId: materialId, bucket: getDiagnostics().bucket, objectKey: note.r2_key || note.file_path };
        console.warn("PDF open blocked because R2 object is missing", error.context);
        throw error;
    }

    return {
        auth: auth,
        note: note
    };
}

function normalizeAttendanceStatus(value) {
    const raw = String(value || "").trim().toLowerCase();
    const map = {
        present: "Present",
        absent: "Absent",
        late: "Late",
        leave: "Leave"
    };
    return map[raw] || "";
}

function getAttendanceStudentName(student) {
    return String((student && student.name) || "").trim();
}

function buildAttendanceSummary(rows) {
    const summary = {
        total_students: rows.length,
        present: 0,
        absent: 0,
        late: 0,
        leave: 0,
        attendance_percentage: 0
    };
    rows.forEach(function (row) {
        const status = normalizeAttendanceStatus(row.status || row.response);
        if (status === "Present") summary.present += 1;
        if (status === "Absent") summary.absent += 1;
        if (status === "Late") summary.late += 1;
        if (status === "Leave") summary.leave += 1;
    });
    summary.attendance_percentage = summary.total_students ? Math.round((summary.present / summary.total_students) * 100) : 0;
    return summary;
}

function getRemainingSeconds(session) {
    if (!session || !session.end_time) return 0;
    const endTime = new Date(session.end_time).getTime();
    return Math.max(0, Math.ceil((endTime - Date.now()) / 1000));
}

function toStudentAttendanceSession(session) {
    return session ? {
        id: session.id,
        course_id: session.course_id,
        batch_id: session.batch_id,
        subject: session.subject,
        lecture_title: session.lecture_title,
        duration_minutes: session.duration_minutes,
        start_time: session.start_time,
        end_time: session.end_time,
        status: session.status,
        created_by: session.created_by
    } : null;
}

async function getAttendanceRows(client, session) {
    const sessionId = String(session && session.id || "");
    const courseId = String(session && session.course_id || "");
    const batchId = String(session && session.batch_id || "").trim();
    if (!sessionId || !courseId) return [];

    let studentQuery = client
        .from("students")
        .select("id, name, course_id, course, batch_id, batch");
    if (batchId) {
        studentQuery = studentQuery.eq("batch_id", batchId);
    } else {
        studentQuery = studentQuery.eq("course_id", courseId);
    }
    const students = await studentQuery.order("name", { ascending: true });
    if (students.error) throw students.error;

    const result = await client
        .from(DB.attendanceResponses.table)
        .select(ATTENDANCE_RESPONSE_COLUMNS)
        .eq("session_id", sessionId)
        .order("response_time", { ascending: true });
    if (result.error) throw result.error;

    const responseByStudentId = {};
    (result.data || []).forEach(function (row) {
        responseByStudentId[String(row.student_id)] = row;
    });

    return (students.data || []).map(function (student) {
        const responseRow = responseByStudentId[String(student.id)] || {};
        return {
            session_id: sessionId,
            attendance_id: responseRow.id || "",
            student_id: String(student.id || ""),
            student_name: getAttendanceStudentName(student) || String(student.id || ""),
            batch_id: student.batch_id || "",
            batch: student.batch || "",
            course_id: courseId,
            status: normalizeAttendanceStatus(responseRow.response),
            response: normalizeAttendanceStatus(responseRow.response),
            remarks: "",
            marked_at: responseRow.response_time || responseRow.created_at || null,
            updated_at: responseRow.response_time || responseRow.created_at || null
        };
    });
}

async function getStudentByIdForAttendance(client, studentId) {
    const studentResult = await client
        .from("students")
        .select("id, name, course_id, course, batch_id, batch, session_id, account_status, fees_status")
        .eq("id", studentId)
        .limit(1);
    if (studentResult.error) {
        console.error("Student attendance lookup failed", {
            table: "students",
            studentId: studentId,
            error: studentResult.error
        });
        throw studentResult.error;
    }
    return studentResult.data && studentResult.data[0] ? studentResult.data[0] : null;
}

async function getBatchForAttendance(client, batchId) {
    const batchResult = await client
        .from("batches")
        .select("id, course_id, batch_name")
        .eq("id", batchId)
        .limit(1);
    if (batchResult.error) throw batchResult.error;
    return batchResult.data && batchResult.data[0] ? batchResult.data[0] : null;
}

async function assertAttendanceBatchMatchesCourse(client, courseId, batchId) {
    const batch = await getBatchForAttendance(client, batchId);
    if (!batch) {
        const error = new Error("Selected batch was not found.");
        error.statusCode = 404;
        throw error;
    }
    if (String(batch.course_id || "") !== String(courseId || "")) {
        const error = new Error("Selected batch does not belong to the selected course.");
        error.statusCode = 400;
        throw error;
    }
    return batch;
}

async function ensureStudentCourseIdForAttendance(client, student) {
    return student;
}
async function getAttendanceSession(client, sessionId) {
    const result = await client
        .from("attendance_sessions")
        .select(ATTENDANCE_SESSION_COLUMNS)
        .eq("id", sessionId)
        .limit(1);
    if (result.error) throw result.error;
    return result.data && result.data[0] ? result.data[0] : null;
}

async function buildAttendanceLivePayload(client, session) {
    const rows = await getAttendanceRows(client, session);
    return {
        success: true,
        session: toStudentAttendanceSession(session),
        summary: buildAttendanceSummary(rows),
        remaining_seconds: getRemainingSeconds(session),
        students: rows
    };
}

async function resolveStudentForAttendance(request) {
    const auth = getStudentAuthFromRequest(request);
    if (!auth.studentId || !auth.sessionToken) {
        const error = new Error("Student session is required.");
        error.statusCode = 401;
        throw error;
    }

    const client = getSupabaseClient();
    let student = await getStudentByIdForAttendance(client, auth.studentId);
    student = await ensureStudentCourseIdForAttendance(client, student);
    const tokens = getStudentTokens(student);
    if (!student || !tokens.includes(auth.sessionToken)) {
        const error = new Error("Invalid or expired student session.");
        error.statusCode = 401;
        throw error;
    }
    if (!isActiveStudent(student)) {
        const error = new Error("Your account is not active.");
        error.statusCode = 403;
        throw error;
    }

    return { client: client, auth: auth, student: student };
}

async function getStudentAttendanceCourseIds(client, student) {
    const courseId = String(student && student.course_id || "").trim();
    return courseId ? [courseId] : [];
}

async function getStudentActiveAttendance(client, student, options) {
    const includeDebug = Boolean(options && options.includeDebug);
    const now = new Date().toISOString();
    const courseId = String(student && student.course_id || "").trim();
    const batchId = String(student && student.batch_id || "").trim();
    const debug = {
        student_id: String(student && student.id || ""),
        student_course_id: courseId,
        student_batch_id: batchId,
        attendance_query: {
            table: "attendance_sessions",
            status: "OPEN",
            course_id: courseId,
            batch_id: batchId,
            start_time: "<= " + now,
            end_time: ">= " + now
        },
        sessions_found: 0,
        query_result: [],
        existing_response: null,
        supabase_error: null
    };
    console.log("Student active attendance lookup", debug);
    if (!courseId || !batchId) {
        debug.reason = !courseId ? "Student course_id is missing." : "Student batch_id is missing.";
        return Object.assign({ active: false, session: null, response: null }, includeDebug ? { debug: debug } : {});
    }

    const expiredResult = await client
        .from("attendance_sessions")
        .select(ATTENDANCE_SESSION_COLUMNS)
        .eq("status", "OPEN")
        .eq("course_id", courseId)
        .eq("batch_id", batchId)
        .lt("end_time", now)
        .order("end_time", { ascending: false })
        .limit(3);
    if (expiredResult.error) {
        debug.supabase_error = expiredResult.error;
        throw expiredResult.error;
    }
    for (const expiredSession of (expiredResult.data || [])) {
        const existingExpired = await getStudentAttendance(client, expiredSession.id, student.id);
        if (!existingExpired) {
            console.log("Auto-marking expired student attendance as Absent", {
                student_id: student.id,
                session_id: expiredSession.id,
                batch_id: batchId
            });
            await upsertAttendance(client, {
                session_id: expiredSession.id,
                student_id: student.id,
                status: "Absent",
                marked_at: expiredSession.end_time || now
            });
        }
    }

    const sessionResult = await client
        .from("attendance_sessions")
        .select(ATTENDANCE_SESSION_COLUMNS)
        .eq("status", "OPEN")
        .eq("course_id", courseId)
        .eq("batch_id", batchId)
        .lte("start_time", now)
        .gte("end_time", now)
        .order("created_at", { ascending: false })
        .limit(1);
    if (sessionResult.error) {
        debug.supabase_error = sessionResult.error;
        throw sessionResult.error;
    }
    const sessions = sessionResult.data || [];
    debug.sessions_found = sessions.length;
    debug.query_result = sessions.map(function (row) {
        return {
            id: row.id,
            course_id: row.course_id,
            batch_id: row.batch_id,
            status: row.status,
            start_time: row.start_time,
            end_time: row.end_time
        };
    });
    const session = sessions[0] || null;
    if (!session) {
        console.log("No active attendance session for student", debug);
        return Object.assign({ active: false, session: null, response: null }, includeDebug ? { debug: debug } : {});
    }

    const existing = await getStudentAttendance(client, session.id, student.id);
    debug.existing_response = existing ? {
        id: existing.id,
        session_id: existing.session_id,
        student_id: existing.student_id,
        response: existing.response,
        response_time: existing.response_time
    } : null;
    console.log("Active attendance session found for student", {
        student_id: student.id,
        course_id: courseId,
        batch_id: batchId,
        session_id: session.id,
        already_responded: Boolean(existing)
    });
    return Object.assign({
        active: true,
        session: session,
        response: existing,
        can_respond: !existing,
        remaining_seconds: getRemainingSeconds(session)
    }, includeDebug ? { debug: debug } : {});
}

async function getStudentAttendance(client, sessionId, studentId) {
    const result = await client
        .from(DB.attendanceResponses.table)
        .select(ATTENDANCE_RESPONSE_COLUMNS)
        .eq("session_id", sessionId)
        .eq("student_id", studentId)
        .limit(1);
    if (result.error) throw result.error;
    return result.data && result.data[0] ? result.data[0] : null;
}

async function upsertAttendance(client, settings) {
    const sessionId = String(settings.session_id || "");
    const studentId = String(settings.student_id || "");
    const newStatus = normalizeAttendanceStatus(settings.status);
    const nowIso = new Date().toISOString();
    const payload = {
        session_id: sessionId,
        student_id: studentId,
        response: newStatus,
        response_time: settings.marked_at || nowIso
    };
    const existing = await getStudentAttendance(client, sessionId, studentId);
    const result = existing && existing.id
        ? await client.from(DB.attendanceResponses.table).update(payload).eq("id", existing.id).select(ATTENDANCE_RESPONSE_COLUMNS).single()
        : await client.from(DB.attendanceResponses.table).insert([payload]).select(ATTENDANCE_RESPONSE_COLUMNS).single();
    if (result.error) throw result.error;
    return result.data;
}

function summarizeStudentAttendance(rows) {
    const summary = {
        total: rows.length,
        present: 0,
        absent: 0,
        late: 0,
        leave: 0,
        percentage: 0
    };
    rows.forEach(function (row) {
        const status = normalizeAttendanceStatus(row.status || row.response);
        if (status === "Present") summary.present += 1;
        if (status === "Absent") summary.absent += 1;
        if (status === "Late") summary.late += 1;
        if (status === "Leave") summary.leave += 1;
    });
    summary.percentage = summary.total ? Math.round((summary.present / summary.total) * 100) : 0;
    return summary;
}

const app = express();
app.disable("x-powered-by");
app.set("etag", "strong");
if (IS_PRODUCTION) {
    app.set("trust proxy", String(process.env.TRUST_PROXY || "loopback"));
}
const ADMIN_SESSION_TTL_MS = Number(process.env.ADMIN_SESSION_TTL_SECONDS || 6 * 60 * 60) * 1000;
const ADMIN_SESSIONS = new Map();
const ADMIN_TOKEN_PREFIX = "adm1.";
const DEFAULT_ALLOWED_ORIGINS = [
    "https://www.vinayakacademy.online",
    "https://vinayakacademy.online",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5500",
    "http://localhost:5501",
    "http://localhost:5502",
    "http://127.0.0.1:5500",
    "http://127.0.0.1:5501",
    "http://127.0.0.1:5502"
];
const configuredAllowedOrigins = String(process.env.ALLOWED_ORIGINS || "")
    .split(",")
    .map(function (origin) { return origin.trim(); })
    .filter(Boolean);
const allowedOrigins = DEFAULT_ALLOWED_ORIGINS.concat(configuredAllowedOrigins);

const corsOptions = {
    origin: function (origin, callback) {
        try {
            if (!origin || allowedOrigins.includes(origin)) {
                callback(null, true);
                return;
            }
        } catch (error) {
            callback(new Error("Invalid CORS origin."));
            return;
        }
        callback(new Error("CORS origin not allowed."));
    },
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "Accept", "X-Student-Id", "X-Session-Token", "X-Admin-Id", "X-Admin-Token", "X-Admin-Password"],
    optionsSuccessStatus: 204
};

app.use(cors(corsOptions));
app.options(/^\/api\//, cors(corsOptions));
app.use(function securityHeaders(request, response, next) {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("X-Frame-Options", "SAMEORIGIN");
    response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (IS_PRODUCTION && request.secure) {
        response.setHeader("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
    }
    next();
});
app.use(compression({
    threshold: 1024
}));
app.use(function noStoreSensitiveResponses(request, response, next) {
    if (/^\/api\/auth\//.test(request.path) ||
        /^\/api\/material\/[^/]+\/(?:access|content)/.test(request.path) ||
        ["/admin.html", "/dashboard.html", "/studymaterial.html", "/profile.html", "/assignments.html", "/attendance.html", "/emi.html", "/pdf-viewer.html", "/login.html", "/admin/login"].includes(request.path)) {
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("Pragma", "no-cache");
    }
    next();
});
app.use(express.json({ limit: "5mb" }));
app.use(express.urlencoded({ extended: true }));

function sanitizeAdmin(admin) {
    return {
        username: admin && admin.username || "",
        role: admin && admin.role || "admin",
        institute_id: admin && admin.institute_id || null,
        full_name: admin && admin.full_name || "",
        account_status: admin && (admin.account_status || admin.status || "active")
    };
}

async function updateLoginFailure(client, tableName, keyColumn, keyValue, attempts) {
    if (!keyValue) return;
    const payload = {
        failed_attempts: attempts,
        last_failed_login: new Date().toISOString(),
        locked_until: attempts >= 5 ? new Date(Date.now() + 60 * 60 * 1000).toISOString() : null
    };
    await client.from(tableName).update(payload).eq(keyColumn, keyValue);
}

function isLockedAccount(record) {
    const lockedUntil = record && record.locked_until ? new Date(record.locked_until).getTime() : 0;
    return Number.isFinite(lockedUntil) && lockedUntil > Date.now();
}

app.post("/api/auth/login", async function (request, response) {
    try {
        const role = formString(request.body.role, 20).toLowerCase();
        const identifier = formString(request.body.identifier || request.body.username || request.body.student_id, 120);
        const password = String(request.body.password || "");
        if (!["student", "admin"].includes(role) || !identifier || !password) {
            response.status(400).json({ success: false, message: "Invalid username or password." });
            return;
        }
        const client = getSupabaseClient();
        if (role === "admin") {
            const result = await client.from("admins").select("username, password, role, institute_id, full_name, account_status, status, failed_attempts, locked_until").eq("username", identifier).limit(1);
            if (result.error) throw result.error;
            const admin = result.data && result.data[0];
            const status = String(admin && (admin.account_status || admin.status || "active")).toLowerCase();
            if (admin && isLockedAccount(admin)) {
                response.status(423).json({ success: false, message: "Too many failed login attempts. Please try again later." });
                return;
            }
            if (!admin || !verifyPassword(password, admin.password) || ["blocked", "disabled", "inactive", "suspended"].includes(status)) {
                if (admin) await updateLoginFailure(client, "admins", "username", admin.username, Number(admin.failed_attempts || 0) + 1);
                response.status(401).json({ success: false, message: "Invalid username or password." });
                return;
            }
            await migratePasswordHash(client, "admins", "username", admin.username, password, admin.password);
            await client.from("admins").update({ failed_attempts: 0, locked_until: null, last_failed_login: null }).eq("username", admin.username);
            const token = createAdminToken(admin);
            response.json({ success: true, role: "admin", admin: sanitizeAdmin(admin), admin_token: token, expires_in_seconds: Math.floor(ADMIN_SESSION_TTL_MS / 1000) });
            return;
        }

        const result = await client.from("students").select(STUDENT_COLUMNS).eq("id", identifier).limit(1);
        if (result.error) throw result.error;
        const student = result.data && result.data[0];
        const status = String(student && student.account_status || "active").toLowerCase();
        const passwordOk = Boolean(student && verifyPassword(password, student.password));
        if (!student || !passwordOk || ["disabled", "inactive", "suspended"].includes(status)) {
            if (student) await updateLoginFailure(client, "students", "id", student.id, Number(student.failed_attempts || 0) + 1);
            response.status(401).json({ success: false, message: "Invalid username or password." });
            return;
        }
        await migratePasswordHash(client, "students", "id", student.id, password, student.password);
        const sessionId = crypto.randomBytes(32).toString("base64url");
        await client.from("students").update({ session_id: sessionId, failed_attempts: 0, locked_until: null, last_failed_login: null }).eq("id", student.id);
        const fresh = await syncStudentOverdueStatus(client, Object.assign({}, student, { session_id: sessionId }));
        const enrolledCourses = await getStudentCourses(client, fresh);
        response.json({ success: true, role: "student", student: Object.assign(sanitizeStudent(fresh), { courses: enrolledCourses }), session_token: sessionId, redirect: "/dashboard.html" });
    } catch (error) {
        sendApiError(response, 500, "Login failed.", error);
    }
});

app.get("/api/auth/session", async function (request, response) {
    try {
        const auth = getStudentAuthFromRequest(request);
        const role = formString(request.query.role || request.get("x-auth-role") || (auth.studentId && auth.sessionToken ? "student" : ""), 20).toLowerCase();
        if (role === "admin") {
            const admin = await requireAdmin(request, response);
            if (!admin) return;
            response.json({ success: true, role: "admin", admin: sanitizeAdmin(admin) });
            return;
        }
        if (role === "student") {
            const resolved = await resolveStudentSessionForAuth(request);
            response.json({ success: true, role: "student", student: sanitizeStudent(resolved.student), session_token: resolved.auth.sessionToken });
            return;
        }
        response.status(400).json({ success: false, message: "Invalid session role." });
    } catch (error) {
        sendApiError(response, error.statusCode || 500, error.message || "Session validation failed.", error);
    }
});

app.post("/api/admin/password/hash", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const password = String(request.body.password || "");
        if (password.length < 8 || password.length > 128) {
            response.status(400).json({ success: false, message: "Password must be 8 to 128 characters." });
            return;
        }
        response.json({ success: true, password_hash: hashPassword(password) });
    } catch (error) {
        sendApiError(response, 500, "Could not prepare password.", error);
    }
});

app.post("/api/upload-material", requireAdminMiddleware, upload.single("file"), async function (request, response) {
    console.log("Request received: POST /api/upload-material");

    let objectKey = "";
    try {
        const file = request.file;
        const payload = validateMaterialRequest(request.body, file);
        const client = getSupabaseClient();
        objectKey = buildObjectKey(payload.primaryCourseId, payload.subject, file.originalname);

        console.log("File received", {
            originalName: file.originalname,
            mimeType: file.mimetype,
            size: file.size
        });
        console.log("Uploading to R2...");
        await uploadPDF(file.buffer, objectKey);
        console.log("Upload success", { objectKey: objectKey });

        let noteId = payload.noteId;
        let oldObjectKey = "";
        const uploadedAt = new Date().toISOString();
        const notePayload = {
            course_id: payload.primaryCourseId,
            subject: payload.subject,
            chapter: payload.chapter || null,
            title: payload.title,
            original_filename: payload.originalFilename || file.originalname,
            r2_key: objectKey,
            file_path: objectKey,
            file_size: file.size,
            mime_type: file.mimetype || "application/pdf",
            course_ids: payload.courseIds,
            uploaded_by: payload.uploadedBy || "admin",
            uploaded_at: uploadedAt,
            created_at: uploadedAt
        };

        if (noteId) {
            const existing = await client.from("notes").select("id,file_path").eq("id", noteId).single();
            if (existing.error) throw existing.error;
            oldObjectKey = existing.data && existing.data.file_path ? existing.data.file_path : "";
            await updateNoteRecord(client, noteId, notePayload);
        } else {
            const insertResult = await insertNoteRecord(client, notePayload);
            noteId = insertResult.data && insertResult.data.id;
            if (!noteId) throw new Error("Supabase insert succeeded without returning notes.id.");
        }

        await syncMaterialCourses(client, noteId, payload.courseIds);
        console.log("Supabase insert success", {
            noteId: noteId,
            courses: payload.courseIds.length
        });

        if (oldObjectKey && oldObjectKey !== objectKey) {
            deletePDF(oldObjectKey).catch(function (deleteError) {
                console.error("Old R2 object cleanup failed", deleteError);
            });
        }

        response.json({
            success: true,
            noteId: noteId,
            key: objectKey,
            file_path: objectKey,
            courseIds: payload.courseIds
        });
    } catch (error) {
        if (objectKey) {
            deletePDF(objectKey).catch(function (deleteError) {
                console.error("R2 cleanup after upload-material failure failed", deleteError);
            });
        }
        const statusCode = error.statusCode || 500;
        sendApiError(response, statusCode, statusCode < 500 ? error.message : "Study material upload failed. Please try again.", error);
    }
});

app.get("/api/materials", async function (request, response) {
    const auth = getStudentAuthFromRequest(request);
    console.log("Material list requested", {
        studentId: auth.studentId
    });

    try {
        if (!auth.studentId || !auth.sessionToken) {
            response.status(401).json({ success: false, message: "Student session is required." });
            return;
        }

        const client = getSupabaseClient();
        const studentResult = await client
            .from("students")
            .select("id, course, course_id, session_id, account_status, fees_status")
            .eq("id", auth.studentId)
            .limit(1);
        if (studentResult.error) throw studentResult.error;

        const student = studentResult.data && studentResult.data[0];
        const tokens = getStudentTokens(student);
        if (!student || !tokens.includes(auth.sessionToken)) {
            response.status(401).json({ success: false, message: "Invalid or expired student session." });
            return;
        }
        if (!isActiveStudent(student)) {
            response.status(403).json({ success: false, message: "Your account is not active." });
            return;
        }

        const courseIds = await getStudentCourseIds(client, student);
        if (!courseIds.length) {
            response.json({ success: true, materials: [] });
            return;
        }

        const page = parsePositiveInt(request.query.page, 1, 100000);
        const limit = parsePositiveInt(request.query.limit, 200, 500);
        const offset = (page - 1) * limit;
        const verifyFiles = String(request.query.verify || "").trim() !== "0";

        const linkResult = await client
            .from("material_courses")
            .select("note_id")
            .in("course_id", courseIds);
        if (linkResult.error) throw linkResult.error;

        const noteIds = Array.from(new Set((linkResult.data || []).map(function (row) {
            return row.note_id;
        }).filter(Boolean)));

        const linkedNotes = noteIds.length
            ? await selectNotes(client, function (query) { return query.in("id", noteIds); })
            : [];
        const legacyNotes = await selectNotes(client, function (query) {
            return query.in("course_id", courseIds);
        });
        const allMaterials = await filterExistingR2Materials(linkedNotes.concat(legacyNotes), { verifyFiles: verifyFiles });
        const materials = allMaterials.slice(offset, offset + limit);

        console.log("Material list returned", {
            studentId: auth.studentId,
            total: materials.length
        });

        response.json({
            success: true,
            materials: materials,
            page: page,
            limit: limit,
            total: allMaterials.length,
            has_more: offset + limit < allMaterials.length
        });
    } catch (error) {
        console.error("Material list fetch error", serializeR2Error(error));
        sendError(response, error, 500);
    }
});

async function resolveStudentForApi(request) {
    const auth = getStudentAuthFromRequest(request);
    if (!auth.studentId || !auth.sessionToken) {
        const error = new Error("Student session is required.");
        error.statusCode = 401;
        throw error;
    }

    const client = getSupabaseClient();
    const studentResult = await client
        .from("students")
        .select(STUDENT_COLUMNS)
        .eq("id", auth.studentId)
        .limit(1);
    if (studentResult.error) throw studentResult.error;
    const student = studentResult.data && studentResult.data[0];
    const tokens = getStudentTokens(student);
    if (!student || !tokens.includes(auth.sessionToken)) {
        const error = new Error("Invalid or expired student session.");
        error.statusCode = 401;
        throw error;
    }
    if (!isActiveStudent(student)) {
        const error = new Error("Your account is not active.");
        error.statusCode = 403;
        throw error;
    }
    const syncedStudent = await syncStudentOverdueStatus(client, student);
    if (!isActiveStudent(syncedStudent)) {
        const error = new Error("Your account is not active.");
        error.statusCode = 403;
        throw error;
    }
    return { client: client, auth: auth, student: syncedStudent };
}

async function resolveStudentSessionForAuth(request) {
    const auth = getStudentAuthFromRequest(request);
    if (!auth.studentId || !auth.sessionToken) {
        const error = new Error("Student session is required.");
        error.statusCode = 401;
        throw error;
    }
    const client = getSupabaseClient();
    const studentResult = await client
        .from("students")
        .select(STUDENT_COLUMNS)
        .eq("id", auth.studentId)
        .limit(1);
    if (studentResult.error) throw studentResult.error;
    const student = studentResult.data && studentResult.data[0];
    const tokens = getStudentTokens(student);
    if (!student || !tokens.includes(auth.sessionToken)) {
        const error = new Error("Invalid or expired student session.");
        error.statusCode = 401;
        throw error;
    }
    if (isDisabledStudent(student)) {
        const error = new Error("Your account is not active.");
        error.statusCode = 403;
        throw error;
    }
    const syncedStudent = await syncStudentOverdueStatus(client, student);
    if (isDisabledStudent(syncedStudent)) {
        const error = new Error("Your account is not active.");
        error.statusCode = 403;
        throw error;
    }
    return { client: client, auth: auth, student: syncedStudent };
}

function sanitizeStudent(student) {
    const safe = Object.assign({}, student || {});
    delete safe.password;
    delete safe.session_id;
    delete safe.session_token;
    delete safe.sessionId;
    if (!safe.name && safe.student_name) safe.name = safe.student_name;
    return safe;
}

async function getStudentFinanceRows(client, studentId) {
    const feeResult = await client
        .from("student_fees")
        .select(STUDENT_FEE_COLUMNS)
        .eq("student_id", studentId)
        .limit(1);
    if (feeResult.error) throw feeResult.error;

    const emiResult = await client
        .from("emis")
        .select(EMI_COLUMNS)
        .eq("student_id", studentId)
        .order("due_date", { ascending: true })
        .limit(60);
    if (emiResult.error) throw emiResult.error;

    return {
        fee: feeResult.data && feeResult.data[0] ? feeResult.data[0] : null,
        emis: emiResult.data || []
    };
}

app.get("/api/student/profile", async function (request, response) {
    try {
        const resolved = await resolveStudentForApi(request);
        const finance = await getStudentFinanceRows(resolved.client, resolved.auth.studentId);
        const courses = await getStudentCourses(resolved.client, resolved.student);
        response.json({
            success: true,
            student: sanitizeStudent(resolved.student),
            courses: courses,
            fee: finance.fee,
            emis: finance.emis
        });
    } catch (error) {
        sendApiError(response, error.statusCode || 500, error.message || "Could not load student profile.", error);
    }
});

app.get("/api/dashboard", async function (request, response) {
    try {
        const resolved = await resolveStudentForApi(request);
        const finance = await getStudentFinanceRows(resolved.client, resolved.auth.studentId);
        const courses = await getStudentCourses(resolved.client, resolved.student);
        const announcementResult = await resolved.client
            .from("announcements")
            .select(ANNOUNCEMENT_COLUMNS)
            .limit(100);
        if (announcementResult.error) throw announcementResult.error;
        response.json({
            success: true,
            student: sanitizeStudent(resolved.student),
            courses: courses,
            fee: finance.fee,
            emis: finance.emis,
            announcements: announcementResult.data || []
        });
    } catch (error) {
        sendApiError(response, error.statusCode || 500, error.message || "Could not load dashboard.", error);
    }
});

app.get("/api/admin/materials", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const client = getSupabaseClient();
        const page = parsePositiveInt(request.query.page, 1, 100000);
        const limit = parsePositiveInt(request.query.limit, 250, 1000);
        const offset = (page - 1) * limit;
        const verifyFiles = String(request.query.verify || "").trim() !== "0";
        const notes = await selectNotes(client, function (query) {
            return query.order("created_at", { ascending: false }).range(offset, offset + limit - 1);
        });
        const materials = await filterExistingR2Materials(notes, { verifyFiles: verifyFiles });
        const noteIds = materials.map(function (note) { return note.id; }).filter(Boolean);
        const links = noteIds.length
            ? await client.from("material_courses").select("note_id, course_id").in("note_id", noteIds)
            : { data: [], error: null };
        if (links.error) throw links.error;
        response.json({
            success: true,
            materials: materials,
            material_courses: links.data || [],
            page: page,
            limit: limit,
            has_more: notes.length === limit
        });
    } catch (error) {
        console.error("Admin material list fetch error", serializeR2Error(error));
        sendError(response, error, 500);
    }
});

app.get("/api/upload-material/health", async function (request, response) {
    const admin = await requireAdmin(request, response);
    if (!admin) return;
    const diagnostics = getDiagnostics();
    response.json({
        success: true,
        route: "/api/upload-material",
        method: "POST",
        r2: {
            accountIdLoaded: Boolean(diagnostics.accountId),
            accessKeyLoaded: diagnostics.accessKeyLoaded,
            secretKeyLoaded: diagnostics.secretKeyLoaded,
            bucketLoaded: Boolean(diagnostics.bucket),
            endpointLoaded: Boolean(diagnostics.endpoint),
            bucket: diagnostics.bucket,
            endpoint: diagnostics.endpoint,
            missingVariables: diagnostics.missingVariables
        }
    });
});

app.get("/api/material/:id", async function (request, response) {
    const materialId = String(request.params.id || "").trim();
    const expiresInSeconds = 300;
    const expiryTime = new Date(Date.now() + expiresInSeconds * 1000).toISOString();

    try {
        const authorized = await resolveAuthorizedMaterial(request, materialId);
        const auth = authorized.auth;
        const note = authorized.note;
        const objectKey = note.r2_key || note.file_path;

        console.log("Generating signed R2 URL", {
            studentId: auth.studentId,
            materialId: materialId,
            bucket: getDiagnostics().bucket,
            objectKey: objectKey,
            expiryTime: expiryTime
        });
        const signedUrl = await generateSignedUrl(objectKey, { expiresIn: expiresInSeconds });
        const fallbackUrl = "/api/material/" + encodeURIComponent(materialId) + "/content?access_token=" + encodeURIComponent(createMaterialAccessToken({
            materialId: materialId,
            studentId: auth.studentId,
            objectKey: objectKey,
            expiresAt: Date.now() + expiresInSeconds * 1000
        }));
        console.log("PDF retrieval step: generated signed URL", {
            materialId: materialId,
            objectKey: objectKey,
            bucket: getDiagnostics().bucket,
            hasSignedUrl: Boolean(signedUrl)
        });
        console.log("Signed URL generated", {
            studentId: auth.studentId,
            materialId: materialId,
            objectKey: objectKey,
            expiryTime: expiryTime
        });

        console.log("PDF retrieval step: final response", {
            success: true,
            materialId: materialId,
            expiresIn: expiresInSeconds,
            expiresAt: expiryTime,
            hasUrl: Boolean(signedUrl)
        });
        response.json({
            success: true,
            url: fallbackUrl,
            signedUrl: signedUrl,
            fallbackUrl: fallbackUrl,
            delivery: "proxy",
            expiresIn: expiresInSeconds,
            expiresAt: expiryTime,
            title: note.title,
            subject: note.subject
        });
    } catch (error) {
        console.error("PDF retrieval fetch error", {
            materialId: materialId,
            studentId: getStudentAuthFromRequest(request).studentId,
            error: serializeR2Error(error)
        });
        sendApiError(response, error.statusCode || 500, error.publicMessage || "PDF could not be opened. Please try again or contact support.", error, Object.assign({
            materialId: materialId,
            studentId: getStudentAuthFromRequest(request).studentId
        }, error.context || {}));
    }
});

function getMaterialAccessSecret() {
    const secret = String(process.env.PDF_ACCESS_SECRET || process.env.SESSION_SECRET || "");
    if (!secret) {
        const error = new Error("Material access token secret is not configured.");
        error.code = "MATERIAL_ACCESS_SECRET_MISSING";
        error.publicMessage = "PDF could not be opened. Please try again or contact support.";
        throw error;
    }
    return secret;
}

function createMaterialAccessToken(payload) {
    const body = Buffer.from(JSON.stringify(payload || {}), "utf8").toString("base64url");
    const signature = crypto
        .createHmac("sha256", getMaterialAccessSecret())
        .update(body)
        .digest("base64url");
    return body + "." + signature;
}

function verifyMaterialAccessToken(token, materialId) {
    const parts = String(token || "").split(".");
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
    const expected = crypto
        .createHmac("sha256", getMaterialAccessSecret())
        .update(parts[0])
        .digest("base64url");
    const received = parts[1];
    if (expected.length !== received.length ||
        !crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(received))) {
        return null;
    }
    let payload = null;
    try {
        payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    } catch (error) {
        return null;
    }
    if (!payload || String(payload.materialId || "") !== String(materialId || "")) return null;
    if (!payload.objectKey || Number(payload.expiresAt || 0) <= Date.now()) return null;
    return payload;
}

function getPdfRangeHeader(request) {
    const range = String(request.get("range") || "").trim();
    if (!/^bytes=\d*-\d*(,\d*-\d*)*$/i.test(range)) return "";
    if (range.indexOf(",") !== -1) return "";
    return range;
}

async function sendPdfObject(request, response, objectKey, context) {
    const info = context || {};
    const range = getPdfRangeHeader(request);
    const pdf = await getPDFObject(objectKey, { range: range });
    response.setHeader("Content-Type", pdf.contentType || "application/pdf");
    response.setHeader("Content-Disposition", "inline; filename=\"study-material.pdf\"");
    response.setHeader("Cache-Control", "private, no-store, max-age=0");
    response.setHeader("Accept-Ranges", "bytes");
    if (pdf.contentRange) {
        response.status(206);
        response.setHeader("Content-Range", pdf.contentRange);
    }
    if (pdf.contentLength) {
        response.setHeader("Content-Length", String(pdf.contentLength));
    }
    console.log("PDF proxy stream started", {
        studentId: info.studentId || "",
        materialId: info.materialId || "",
        bucket: pdf.bucket || getDiagnostics().bucket,
        objectKey: pdf.objectKey || objectKey,
        contentRange: pdf.contentRange || "",
        contentLength: pdf.contentLength || "",
        contentType: pdf.contentType || "application/pdf"
    });

    const body = pdf.body;
    if (!body) {
        throw new Error("R2 returned an empty PDF body.");
    }
    if (typeof body.pipe === "function") {
        body.on("error", function (error) {
            console.error("PDF proxy stream body error", {
                studentId: info.studentId || "",
                materialId: info.materialId || "",
                objectKey: pdf.objectKey || objectKey,
                error: serializeR2Error(error)
            });
            if (!response.headersSent) {
                response.status(500).end("Could not stream PDF.");
            } else {
                response.destroy(error);
            }
        });
        body.pipe(response);
        return;
    }
    if (typeof body.transformToByteArray === "function") {
        const bytes = await body.transformToByteArray();
        response.end(Buffer.from(bytes));
        return;
    }
    if (body[Symbol.asyncIterator]) {
        Readable.from(body).pipe(response);
        return;
    }
    throw new Error("Unsupported R2 PDF body stream.");
}

app.get("/api/material/:id/content", async function (request, response) {
    const materialId = String(request.params.id || "").trim();
    try {
        const tokenPayload = verifyMaterialAccessToken(request.query.access_token, materialId);
        let studentId = "";
        let objectKey = "";
        if (tokenPayload) {
            studentId = String(tokenPayload.studentId || "");
            objectKey = String(tokenPayload.objectKey || "");
        } else {
            const authorized = await resolveAuthorizedMaterial(request, materialId);
            studentId = authorized.auth.studentId;
            objectKey = authorized.note.r2_key || authorized.note.file_path;
        }
        console.log("PDF content proxy requested", {
            studentId: studentId,
            materialId: materialId,
            bucket: getDiagnostics().bucket,
            objectKey: objectKey
        });
        await sendPdfObject(request, response, objectKey, {
            studentId: studentId,
            materialId: materialId
        });
    } catch (error) {
        console.error("PDF content proxy error", {
            materialId: materialId,
            studentId: getStudentAuthFromRequest(request).studentId,
            error: serializeR2Error(error)
        });
        sendApiError(response, error.statusCode || 500, error.publicMessage || "PDF could not be opened. Please try again or contact support.", error, Object.assign({
            materialId: materialId,
            studentId: getStudentAuthFromRequest(request).studentId
        }, error.context || {}));
    }
});

app.get("/api/attendance/batches", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const courseId = String(request.query.course_id || "").trim();
        const client = getSupabaseClient();
        let query = client
            .from(DB.batches.table)
            .select(DB.batches.columns)
            .order(DB.batches.name, { ascending: true });
        if (courseId) query = query.eq(DB.batches.courseId, courseId);
        const result = await query;
        if (result.error) throw result.error;
        const batches = (result.data || []).map(function (batch) {
            return {
                id: batch[DB.batches.id],
                name: batch[DB.batches.name],
                course_id: batch[DB.batches.courseId],
                timing: batch[DB.batches.timing],
                status: batch[DB.batches.status]
            };
        });
        response.json({ success: true, batches: batches });
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not load batches.", error);
    }
});

app.post("/api/attendance/start", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const courseId = String(request.body.course_id || "").trim();
        const batchId = String(request.body.batch_id || request.body.batch || "").trim();
        const durationMinutes = Math.max(1, Math.floor(Number(request.body.duration_minutes || 5)));
        const createdBy = String(request.body.created_by || "admin").trim();
        if (!courseId || !batchId) {
            response.status(400).json({ success: false, message: "course_id and batch_id are required." });
            return;
        }
        const client = getSupabaseClient();
        await assertAttendanceBatchMatchesCourse(client, courseId, batchId);
        const startTime = new Date();
        const endTime = new Date(startTime.getTime() + durationMinutes * 60 * 1000);
        const sessionPayload = {
            id: crypto.randomUUID(),
            course_id: courseId,
            batch_id: batchId,
            subject: "Attendance",
            lecture_title: "Batch Attendance",
            duration_minutes: durationMinutes,
            start_time: startTime.toISOString(),
            end_time: endTime.toISOString(),
            status: "OPEN",
            created_by: createdBy
        };
        const sessionInsert = await client
            .from("attendance_sessions")
            .insert([sessionPayload])
            .select(ATTENDANCE_SESSION_COLUMNS)
            .single();
        if (sessionInsert.error) throw sessionInsert.error;
        console.log("Attendance session inserted row", {
            id: sessionInsert.data.id,
            course_id: sessionInsert.data.course_id,
            batch_id: sessionInsert.data.batch_id,
            status: sessionInsert.data.status,
            start_time: sessionInsert.data.start_time,
            end_time: sessionInsert.data.end_time
        });
        response.json(await buildAttendanceLivePayload(client, sessionInsert.data));
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not start attendance.", error);
    }
});

app.get("/api/attendance/live/:sessionId", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const client = getSupabaseClient();
        const session = await getAttendanceSession(client, request.params.sessionId);
        if (!session) {
            response.status(404).json({ success: false, message: "Attendance session not found." });
            return;
        }
        response.json(await buildAttendanceLivePayload(client, session));
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not load attendance.", error);
    }
});

app.post("/api/attendance/mark", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const sessionId = String(request.body.session_id || "").trim();
        const studentId = String(request.body.student_id || "").trim();
        const status = normalizeAttendanceStatus(request.body.status);
        if (!sessionId || !studentId || !status) {
            response.status(400).json({ success: false, message: "session_id, student_id, and status are required." });
            return;
        }
        const client = getSupabaseClient();
        const session = await getAttendanceSession(client, sessionId);
        if (!session) {
            response.status(404).json({ success: false, message: "Attendance session not found." });
            return;
        }
        const row = await upsertAttendance(client, {
            session_id: sessionId,
            student_id: studentId,
            status: status,
            remarks: request.body.remarks || ""
        });
        response.json(Object.assign(await buildAttendanceLivePayload(client, session), { attendance: row }));
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not mark attendance.", error);
    }
});

app.get("/api/attendance/edit", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const courseId = String(request.query.course_id || "").trim();
        const batchId = String(request.query.batch_id || "").trim();
        const date = String(request.query.date || "").trim();
        if (!courseId || !batchId || !date) {
            response.status(400).json({ success: false, message: "course_id, batch_id, and date are required." });
            return;
        }
        const client = getSupabaseClient();
        await assertAttendanceBatchMatchesCourse(client, courseId, batchId);
        const sessionResult = await client
            .from("attendance_sessions")
            .select(ATTENDANCE_SESSION_COLUMNS)
            .eq("course_id", courseId)
            .eq("batch_id", batchId)
            .gte("created_at", date + "T00:00:00")
            .lt("created_at", date + "T23:59:59.999")
            .order("created_at", { ascending: false })
            .limit(1);
        if (sessionResult.error) throw sessionResult.error;
        let session = sessionResult.data && sessionResult.data[0] ? sessionResult.data[0] : null;
        if (!session) {
            const insert = await client
                .from("attendance_sessions")
                .insert([{ id: crypto.randomUUID(), course_id: courseId, batch_id: batchId, subject: "Attendance", lecture_title: "Batch Attendance", duration_minutes: 5, start_time: date + "T00:00:00.000Z", end_time: date + "T00:05:00.000Z", status: "OPEN", created_at: date + "T00:00:00.000Z", created_by: "admin" }])
                .select(ATTENDANCE_SESSION_COLUMNS)
                .single();
            if (insert.error) throw insert.error;
            session = insert.data;
        }
        response.json(await buildAttendanceLivePayload(client, session));
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not load attendance edit rows.", error);
    }
});

app.get("/api/attendance/history", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const client = getSupabaseClient();
        let query = client
            .from("attendance_sessions")
            .select(ATTENDANCE_SESSION_COLUMNS)
            .order("created_at", { ascending: false });
        if (request.query.course_id) query = query.eq("course_id", String(request.query.course_id));
        if (request.query.batch_id) query = query.eq("batch_id", String(request.query.batch_id));
        if (request.query.date) {
            const date = String(request.query.date);
            query = query.gte("created_at", date + "T00:00:00").lt("created_at", date + "T23:59:59.999");
        }
        const result = await query;
        if (result.error) throw result.error;
        response.json({ success: true, sessions: result.data || [] });
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not load attendance history.", error);
    }
});

app.get("/api/attendance/report", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const client = getSupabaseClient();
        const pageSettings = getPageSettings(request, { limit: 50, max: 500 });
        const fromDate = String(request.query.from_date || request.query.from || "").trim();
        const toDate = String(request.query.to_date || request.query.to || "").trim();
        let sessionQuery = client
            .from("attendance_sessions")
            .select(ATTENDANCE_SESSION_COLUMNS)
            .order("created_at", { ascending: false });
        if (fromDate) sessionQuery = sessionQuery.gte("created_at", fromDate + "T00:00:00");
        if (toDate) sessionQuery = sessionQuery.lt("created_at", toDate + "T23:59:59.999");
        if (request.query.course_id) sessionQuery = sessionQuery.eq("course_id", String(request.query.course_id));
        if (request.query.batch_id) sessionQuery = sessionQuery.eq("batch_id", String(request.query.batch_id));
        const sessionResult = await sessionQuery;
        if (sessionResult.error) throw sessionResult.error;
        const sessions = sessionResult.data || [];
        const sessionIds = sessions.map(function (session) { return session.id; });
        let rows = [];
        let totalRows = 0;
        if (sessionIds.length) {
            let attendanceQuery = client
                .from(DB.attendanceResponses.table)
                .select(ATTENDANCE_RESPONSE_COLUMNS, { count: "exact" })
                .in("session_id", sessionIds);
            if (request.query.student_id) attendanceQuery = attendanceQuery.eq("student_id", String(request.query.student_id));
            if (request.query.status) attendanceQuery = attendanceQuery.eq("response", normalizeAttendanceStatus(request.query.status));
            const attendanceResult = await attendanceQuery.range(pageSettings.from, pageSettings.to);
            if (attendanceResult.error) throw attendanceResult.error;
            rows = attendanceResult.data || [];
            totalRows = attendanceResult.count || 0;
        }
        const sessionById = {};
        sessions.forEach(function (session) {
            sessionById[String(session.id)] = session;
        });
        const studentIds = Array.from(new Set(rows.map(function (row) { return row.student_id; }).filter(Boolean)));
        let students = [];
        if (studentIds.length) {
            const studentResult = await client
                .from("students")
                .select("id, name, course_id, course, batch_id, batch")
                .in("id", studentIds);
            if (studentResult.error) throw studentResult.error;
            students = studentResult.data || [];
        }
        const studentById = {};
        students.forEach(function (student) {
            studentById[String(student.id)] = student;
        });
        const batchIds = Array.from(new Set(sessions.map(function (session) { return session.batch_id; }).concat(students.map(function (student) { return student.batch_id; })).filter(Boolean)));
        let batches = [];
        if (batchIds.length) {
            const batchResult = await client
                .from("batches")
                .select("id, batch_name")
                .in("id", batchIds);
            if (batchResult.error) throw batchResult.error;
            batches = batchResult.data || [];
        }
        const batchById = {};
        batches.forEach(function (batch) {
            batchById[String(batch.id)] = batch;
        });
        const report = rows.map(function (row) {
            const session = sessionById[String(row.session_id)] || {};
            const student = studentById[String(row.student_id)] || {};
            const batch = batchById[String(session.batch_id || student.batch_id)] || {};
            return {
                student_name: getAttendanceStudentName(student) || row.student_id,
                student_id: row.student_id,
                batch_id: session.batch_id || student.batch_id || "",
                batch: batch.batch_name || student.batch || "",
                course_id: session.course_id || "",
                course: student.course || "",
                date: String(session.start_time || session.created_at || row.response_time || "").slice(0, 10),
                status: normalizeAttendanceStatus(row.response),
                response: normalizeAttendanceStatus(row.response),
                time: row.response_time,
                remarks: ""
            };
        });
        response.json({
            success: true,
            rows: report,
            summary: buildAttendanceSummary(report),
            page: pageSettings.page,
            limit: pageSettings.limit,
            total: totalRows || report.length,
            total_pages: Math.max(1, Math.ceil(Number(totalRows || report.length) / pageSettings.limit)),
            has_more: pageSettings.to + 1 < Number(totalRows || 0)
        });
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not generate attendance report.", error);
    }
});

app.get("/api/attendance/report/:sessionId", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const client = getSupabaseClient();
        const session = await getAttendanceSession(client, request.params.sessionId);
        if (!session) {
            response.status(404).json({ success: false, message: "Attendance session not found." });
            return;
        }
        response.json(await buildAttendanceLivePayload(client, session));
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not load attendance report.", error);
    }
});

app.get("/api/attendance/dashboard", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const client = getSupabaseClient();
        const today = new Date().toISOString().slice(0, 10);
        const sessionResult = await client
            .from("attendance_sessions")
            .select(ATTENDANCE_SESSION_COLUMNS)
            .gte("created_at", today + "T00:00:00")
            .lt("created_at", today + "T23:59:59.999");
        if (sessionResult.error) throw sessionResult.error;
        const sessions = sessionResult.data || [];
        const sessionIds = sessions.map(function (session) { return session.id; });
        let rows = [];
        if (sessionIds.length) {
            const attendanceResult = await client
                .from(DB.attendanceResponses.table)
                .select(ATTENDANCE_RESPONSE_COLUMNS)
                .in("session_id", sessionIds);
            if (attendanceResult.error) throw attendanceResult.error;
            rows = attendanceResult.data || [];
        }
        const payload = { success: true, summary: buildAttendanceSummary(rows) };
        if (String(request.query.include_sessions || "").trim() === "1") {
            payload.sessions = sessions;
        }
        response.json(payload);
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not load attendance dashboard.", error);
    }
});

app.get("/api/student/attendance/active", async function (request, response) {
    try {
        const resolved = await resolveStudentForAttendance(request);
        const payload = await getStudentActiveAttendance(resolved.client, resolved.student, { includeDebug: shouldIncludeDebug(request) });
        response.json(Object.assign({ success: true }, payload));
    } catch (error) {
        sendApiError(response, error.statusCode || 500, error.message || "Could not check active attendance.", error);
    }
});

app.post("/api/student/attendance/respond", async function (request, response) {
    try {
        const resolved = await resolveStudentForAttendance(request);
        const sessionId = String(request.body.session_id || "").trim();
        const requestedStatus = normalizeAttendanceStatus(request.body.response || request.body.status);
        const autoTimeout = Boolean(request.body.auto_timeout);
        if (!sessionId || !requestedStatus || !["Present", "Absent"].includes(requestedStatus)) {
            response.status(400).json({ success: false, message: "session_id and Present/Absent response are required." });
            return;
        }

        const session = await getAttendanceSession(resolved.client, sessionId);
        if (!session) {
            response.status(404).json({ success: false, message: "Attendance session not found." });
            return;
        }

        const studentCourseId = String(resolved.student.course_id || "").trim();
        const studentBatchId = String(resolved.student.batch_id || "").trim();
        const sessionCourseId = String(session.course_id || "").trim();
        const sessionBatchId = String(session.batch_id || "").trim();
        console.log("Student attendance response attempt", {
            student_id: resolved.student.id,
            student_course_id: studentCourseId,
            student_batch_id: studentBatchId,
            session_id: sessionId,
            session_course_id: sessionCourseId,
            session_batch_id: sessionBatchId,
            response: requestedStatus,
            auto_timeout: autoTimeout
        });

        if (!studentCourseId || !studentBatchId || studentCourseId !== sessionCourseId || studentBatchId !== sessionBatchId) {
            response.status(403).json({ success: false, message: "You are not allowed to respond to this attendance session." });
            return;
        }

        const nowMs = Date.now();
        const startMs = new Date(session.start_time).getTime();
        const endMs = new Date(session.end_time).getTime();
        const isOpen = String(session.status || "").toUpperCase() === "OPEN";
        const withinTime = Number.isFinite(startMs) && Number.isFinite(endMs) && startMs <= nowMs && nowMs <= endMs;
        const timeoutAbsent = autoTimeout && requestedStatus === "Absent" && Number.isFinite(endMs) && nowMs >= endMs;
        if (!isOpen || (!withinTime && !timeoutAbsent)) {
            response.status(409).json({ success: false, message: "Attendance session is closed." });
            return;
        }

        const existing = await getStudentAttendance(resolved.client, sessionId, resolved.student.id);
        if (existing) {
            response.json({
                success: true,
                message: "Attendance Submitted",
                already_submitted: true,
                attendance: existing
            });
            return;
        }

        const row = await upsertAttendance(resolved.client, {
            session_id: sessionId,
            student_id: resolved.student.id,
            status: requestedStatus,
            marked_at: timeoutAbsent ? session.end_time : new Date().toISOString()
        });
        console.log("Student attendance response saved", {
            student_id: resolved.student.id,
            session_id: sessionId,
            response: requestedStatus,
            response_id: row && row.id
        });
        response.json({
            success: true,
            message: "Attendance Submitted Successfully",
            attendance: row
        });
    } catch (error) {
        sendApiError(response, error.statusCode || 500, error.message || "Could not submit attendance.", error);
    }
});

app.get("/api/student/attendance/history", async function (request, response) {
    try {
        const resolved = await resolveStudentForAttendance(request);
        const pageSettings = getPageSettings(request, { limit: 30, max: 120 });
        const attendanceResult = await resolved.client
            .from(DB.attendanceResponses.table)
            .select(ATTENDANCE_RESPONSE_COLUMNS, { count: "exact" })
            .eq("student_id", resolved.auth.studentId)
            .order("response_time", { ascending: false })
            .range(pageSettings.from, pageSettings.to);
        if (attendanceResult.error) throw attendanceResult.error;
        const rows = attendanceResult.data || [];
        const sessionIds = Array.from(new Set(rows.map(function (row) { return row.session_id; }).filter(Boolean)));
        let sessions = [];
        if (sessionIds.length) {
            const sessionResult = await resolved.client
                .from("attendance_sessions")
                .select(ATTENDANCE_SESSION_COLUMNS)
                .in("id", sessionIds);
            if (sessionResult.error) throw sessionResult.error;
            sessions = sessionResult.data || [];
        }
        const sessionById = {};
        sessions.forEach(function (session) {
            sessionById[String(session.id)] = session;
        });
        const records = rows.map(function (row) {
            return Object.assign({}, row, {
                status: normalizeAttendanceStatus(row.response),
                marked_at: row.response_time || row.created_at,
                session: sessionById[String(row.session_id)] || null
            });
        });
        response.json({
            success: true,
            summary: summarizeStudentAttendance(records),
            records: records,
            page: pageSettings.page,
            limit: pageSettings.limit,
            total: attendanceResult.count || records.length,
            has_more: pageSettings.to + 1 < Number(attendanceResult.count || 0)
        });
    } catch (error) {
        sendApiError(response, error.statusCode || 500, error.message || "Could not load student attendance history.", error);
    }
});

app.get("/api/admin/dashboard/stats", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const client = getSupabaseClient();
        await syncAllOverdueEmis(client);
        const course = String(request.query.course || "").trim();
        const courseId = String(request.query.course_id || "").trim();
        const today = new Date().toISOString().slice(0, 10);
        const todayStart = today + "T00:00:00.000Z";
        const tomorrowStart = new Date(Date.parse(todayStart) + 24 * 60 * 60 * 1000).toISOString();
        const applyStudentScope = function (query) {
            if (courseId) return query.eq("course_id", courseId);
            if (course) return query.eq("course", course);
            return query;
        };
        const scopeActive = Boolean(courseId || course);
        const scopedStudentResult = scopeActive
            ? await applyStudentScope(client.from("students").select("id")).order("id", { ascending: true })
            : { data: [], error: null };
        if (scopedStudentResult.error) throw scopedStudentResult.error;
        const scopedStudentIds = (scopedStudentResult.data || []).map(function (student) { return String(student.id || ""); }).filter(Boolean);
        const applyEmiScope = function (query) {
            if (!scopeActive) return query;
            return scopedStudentIds.length ? query.in("student_id", scopedStudentIds) : query.eq("student_id", "__no_matching_student__");
        };

        const [
            totalStudents,
            activeStudents,
            blockedStudents,
            linkedBatchStudents,
            totalCourses,
            totalBatches,
            activeBatches,
            totalNotes,
            totalAnnouncements,
            pendingEmis,
            paidEmis,
            todayDueEmis,
            todayAttendance,
            totalAttendanceSessions,
            newEnquiries,
            pendingAdmissions,
            approvedStudents,
            rejectedApplications,
            recentAdmissionsResult,
            pendingEmisResult,
            todayDueEmisResult,
            dueEmiStudentIdsResult
        ] = await Promise.all([
            countRows(client, "students", "id", applyStudentScope),
            countRows(client, "students", "id", function (query) { return applyStudentScope(query).eq("account_status", "active"); }),
            countRows(client, "students", "id", function (query) { return applyStudentScope(query).in("account_status", ["blocked", "disabled", "inactive", "suspended"]); }),
            countRows(client, "students", "id", function (query) { return applyStudentScope(query).not("batch_id", "is", null); }),
            countRows(client, "courses", "id"),
            countRows(client, "batches", "id"),
            countRows(client, "batches", "id", function (query) { return query.eq("status", "Active"); }),
            countRows(client, "notes", "id"),
            countRows(client, "announcements", "id"),
            countRows(client, "emis", "id", function (query) { return applyEmiScope(query).eq("status", "pending"); }),
            countRows(client, "emis", "id", function (query) { return applyEmiScope(query).eq("status", "paid"); }),
            countRows(client, "emis", "id", function (query) { return applyEmiScope(query).neq("status", "paid").eq("due_date", today); }),
            countRows(client, "attendance_responses", "id", function (query) { return query.gte("response_time", todayStart).lt("response_time", tomorrowStart); }),
            countRows(client, "attendance_sessions", "id"),
            countRows(client, "enquiries", "id", function (query) { return query.eq("enquiry_type", "general_enquiry").eq("status", "new"); }),
            countRows(client, "enquiries", "id", function (query) { return query.eq("enquiry_type", "course_admission").eq("status", "pending"); }),
            countRows(client, "enquiries", "id", function (query) { return query.eq("enquiry_type", "course_admission").in("status", ["approved", "student_created", "accepted"]).not("student_id", "is", null); }),
            countRows(client, "enquiries", "id", function (query) { return query.eq("enquiry_type", "course_admission").eq("status", "rejected"); }),
            applyStudentScope(client.from("students").select("id, name, course, admission_date, created_at, account_status, fees_status")).not("admission_date", "is", null).order("admission_date", { ascending: false }).limit(5),
            applyEmiScope(client.from("emis").select("id, student_id, emi_number, amount, due_date, status")).eq("status", "pending").order("due_date", { ascending: true }).limit(5),
            applyEmiScope(client.from("emis").select("id, student_id, emi_number, amount, due_date, status")).neq("status", "paid").eq("due_date", today).order("emi_number", { ascending: true }).limit(10),
            applyEmiScope(client.from("emis").select("student_id, due_date, status")).neq("status", "paid").order("due_date", { ascending: true }).limit(100)
        ]);
        [recentAdmissionsResult, pendingEmisResult, todayDueEmisResult, dueEmiStudentIdsResult].forEach(function (result) {
            if (result.error) throw result.error;
        });
        const dueStudentIds = Array.from(new Set((dueEmiStudentIdsResult.data || []).map(function (emi) {
            return String(emi.student_id || "");
        }).filter(Boolean))).slice(0, 5);
        const dueStudentsResult = dueStudentIds.length
            ? await client.from("students").select("id, name, course, fees_status").in("id", dueStudentIds)
            : { data: [], error: null };
        if (dueStudentsResult.error) throw dueStudentsResult.error;
        const dueStudentsById = {};
        (dueStudentsResult.data || []).forEach(function (student) {
            dueStudentsById[String(student.id)] = student;
        });
        const dueStudents = dueStudentIds.map(function (studentId) {
            return dueStudentsById[studentId];
        }).filter(Boolean);

        response.json({
            success: true,
            stats: {
                total_students: totalStudents,
                active_students: activeStudents,
                blocked_students: blockedStudents,
                linked_batch_students: linkedBatchStudents,
                total_courses: totalCourses,
                total_batches: totalBatches,
                active_batches: activeBatches,
                total_notes: totalNotes,
                total_announcements: totalAnnouncements,
                pending_emi: pendingEmis,
                paid_emi: paidEmis,
                today_due_emi: todayDueEmis,
                today_attendance: todayAttendance,
                total_attendance_sessions: totalAttendanceSessions,
                new_enquiries: newEnquiries,
                pending_admissions: pendingAdmissions,
                approved_students: approvedStudents,
                rejected_applications: rejectedApplications,
                filters: {
                    course: course,
                    course_id: courseId
                }
            },
            lists: {
                recent_admissions: recentAdmissionsResult.data || [],
                due_emi_students: dueStudents,
                pending_emis: pendingEmisResult.data || [],
                today_due_emis: todayDueEmisResult.data || []
            }
        });
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not load dashboard statistics.", error);
    }
});

app.get("/api/admin/students", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const client = getSupabaseClient();
        const pageSettings = getPageSettings(request, { limit: 25, max: 100 });
        let query = client
            .from("students")
            .select(STUDENT_ADMIN_COLUMNS, { count: "exact" });
        query = applyIlikeOr(query, ["id", "name", "father_name", "course", "batch"], request.query.search);
        if (request.query.course_id) query = query.eq("course_id", String(request.query.course_id));
        if (request.query.course) query = query.eq("course", String(request.query.course));
        if (request.query.batch_id) query = query.eq("batch_id", String(request.query.batch_id));
        if (request.query.status) query = query.eq("account_status", String(request.query.status));
        const result = await query
            .order("id", { ascending: false })
            .range(pageSettings.from, pageSettings.to);
        if (result.error) throw result.error;
        const students = await Promise.all((result.data || []).map(async function (student) {
            let enrolledCourses = [];
            try { enrolledCourses = await getStudentCourses(client, student); } catch (error) { if (!['42P01', 'PGRST205', 'PGRST204'].includes(error.code)) throw error; }
            return Object.assign({}, student, { enrolled_courses: enrolledCourses });
        }));
        sendPaged(response, students, result.count, pageSettings);
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not load students.", error);
    }
});

app.get("/api/admin/approved-students", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const client = getSupabaseClient();
        const pageSettings = getPageSettings(request, { limit: 25, max: 100 });
        let query = client
            .from("approved_students")
            .select("*", { count: "exact" });
        const search = formString(request.query.search, 120);
        if (search) {
            const cleanedSearch = search.replace(/[%(),]/g, " ");
            const digits = search.replace(/\D/g, "");
            if (digits && digits.length >= 6 && digits.length === search.replace(/\s/g, "").length) {
                query = query.eq("mobile", Number(digits));
            } else {
                query = query.or(["student_id", "student_name", "email", "application_number", "course_name"].map(function (column) {
                    return column + ".ilike.%" + cleanedSearch + "%";
                }).join(","));
            }
        }
        if (request.query.course) query = query.ilike("course_name", "%" + formString(request.query.course, 120) + "%");
        if (request.query.status) query = query.eq("course_access_status", formString(request.query.status, 40));
        if (request.query.date_from) query = query.gte("approved_at", formString(request.query.date_from, 30));
        if (request.query.date_to) query = query.lte("approved_at", formString(request.query.date_to, 30) + "T23:59:59");
        const sort = String(request.query.sort || "newest");
        if (sort === "oldest") query = query.order("approved_at", { ascending: true, nullsFirst: false });
        else if (sort === "name") query = query.order("student_name", { ascending: true });
        else if (sort === "student_id") query = query.order("student_id", { ascending: true });
        else query = query.order("approved_at", { ascending: false, nullsFirst: false });
        const result = await query.range(pageSettings.from, pageSettings.to);
        if (result.error) throw result.error;
        const rows = (result.data || []).map(function (row) {
            return Object.assign({}, row, {
                student_id: row.student_id || row.id || "",
                student_name: row.student_name || row.name || "",
                mobile: row.mobile || row.phone || "",
                course: row.course || row.course_name || row.course_name_snapshot || "",
                application_number: row.application_number || row.enquiry_number || "",
                approval_date: row.approval_date || row.approved_at || row.accepted_at || "",
                course_start_date: row.course_start_date || row.start_date || row.admission_date || "",
                course_end_date: row.course_end_date || row.end_date || "",
                account_status: row.account_status || "active",
                course_access_status: row.course_access_status || "active"
            });
        });
        sendPaged(response, rows, result.count, pageSettings);
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not load approved students.", error);
    }
});

app.get("/api/admin/fees", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const client = getSupabaseClient();
        const pageSettings = getPageSettings(request, { limit: 50, max: 200 });
        let query = client.from("student_fees").select(STUDENT_FEE_COLUMNS, { count: "exact" });
        if (request.query.student_id) query = query.eq("student_id", String(request.query.student_id));
        if (request.query.status) query = query.eq("status", String(request.query.status));
        query = applyIlikeOr(query, ["student_id", "status"], request.query.search);
        const result = await query.order("id", { ascending: false }).range(pageSettings.from, pageSettings.to);
        if (result.error) throw result.error;
        sendPaged(response, result.data || [], result.count, pageSettings);
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not load fees.", error);
    }
});

app.get("/api/admin/emis", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const client = getSupabaseClient();
        // Do not block the admin table on the maintenance pass. On production
        // datasets this pass can update many EMI/student rows and a slow or
        // temporarily restricted update must not leave the UI stuck loading.
        syncAllOverdueEmis(client).catch(function (error) {
            console.error("Background overdue EMI sync failed", error);
        });
        const pageSettings = getPageSettings(request, { limit: 25, max: 200 });
        let query = client.from("emis").select(EMI_COLUMNS, { count: "exact" });
        if (request.query.student_id) query = query.eq("student_id", String(request.query.student_id));
        if (request.query.status) query = query.eq("status", String(request.query.status));
        query = applyIlikeOr(query, ["student_id", "status"], request.query.search);
        const result = await query.order("due_date", { ascending: true }).range(pageSettings.from, pageSettings.to);
        if (result.error) throw result.error;
        sendPaged(response, result.data || [], result.count, pageSettings);
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not load EMIs.", error);
    }
});

app.post("/api/admin/emis", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const client = getSupabaseClient();
        const studentId = String(request.body.student_id || "").trim();
        const emiNumber = Math.floor(Number(request.body.emi_number || 0));
        const amount = Number(request.body.amount || 0);
        const dueDate = String(request.body.due_date || "").trim();
        const status = String(request.body.status || "pending").trim().toLowerCase();
        const paidDate = String(request.body.paid_date || "").trim();

        if (!studentId) {
            response.status(400).json({ success: false, message: "student_id is required." });
            return;
        }
        if (!emiNumber || emiNumber < 1) {
            response.status(400).json({ success: false, message: "Valid emi_number is required." });
            return;
        }
        if (!Number.isFinite(amount) || amount < 0) {
            response.status(400).json({ success: false, message: "Valid EMI amount is required." });
            return;
        }
        if (!dueDate) {
            response.status(400).json({ success: false, message: "due_date is required." });
            return;
        }
        if (!["pending", "paid", "overdue"].includes(status)) {
            response.status(400).json({ success: false, message: "Invalid EMI status." });
            return;
        }

        const studentResult = await client
            .from("students")
            .select("id")
            .eq("id", studentId)
            .limit(1);
        if (studentResult.error) {
            console.error("EMI create student lookup failed", studentResult.error);
            throw studentResult.error;
        }
        if (!studentResult.data || !studentResult.data.length) {
            response.status(404).json({ success: false, message: "Student was not found." });
            return;
        }

        const payload = {
            student_id: studentId,
            emi_number: emiNumber,
            amount: amount,
            due_date: dueDate,
            paid_date: paidDate || null,
            status: status
        };
        console.log("Creating EMI row", payload);
        const insertResult = await client
            .from("emis")
            .insert([payload])
            .select(EMI_COLUMNS)
            .single();
        if (insertResult.error) {
            console.error("EMI insert failed", {
                payload: payload,
                error: insertResult.error
            });
            throw insertResult.error;
        }
        if (!insertResult.data || !insertResult.data.id) {
            const error = new Error("EMI insert did not return a created row.");
            console.error("EMI insert missing returned row", {
                payload: payload,
                result: insertResult
            });
            throw error;
        }
        console.log("EMI insert confirmed", {
            id: insertResult.data.id,
            student_id: insertResult.data.student_id,
            emi_number: insertResult.data.emi_number
        });
        const refreshedStudentResult = await client.from("students").select(STUDENT_COLUMNS).eq("id", studentId).maybeSingle();
        if (refreshedStudentResult.error) throw refreshedStudentResult.error;
        const syncedStudent = refreshedStudentResult.data ? await syncStudentOverdueStatus(client, refreshedStudentResult.data) : null;
        response.status(201).json({
            success: true,
            message: "EMI added.",
            emi: insertResult.data,
            student: syncedStudent ? sanitizeStudent(syncedStudent) : null
        });
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not add EMI.", error);
    }
});

app.patch("/api/admin/emis/:id", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const client = getSupabaseClient();
        const emiId = String(request.params.id || "").trim();
        const studentId = String(request.body.student_id || request.query.student_id || "").trim();
        if (!emiId) {
            response.status(400).json({ success: false, message: "EMI id is required." });
            return;
        }
        if (!studentId) {
            response.status(400).json({ success: false, message: "student_id is required." });
            return;
        }
        const payload = {};
        if (request.body.emi_number !== undefined) payload.emi_number = Math.floor(Number(request.body.emi_number || 0));
        if (request.body.amount !== undefined) payload.amount = Number(request.body.amount || 0);
        if (request.body.due_date !== undefined) payload.due_date = String(request.body.due_date || "").trim() || null;
        if (request.body.status !== undefined) {
            const status = String(request.body.status || "").trim().toLowerCase();
            if (!["pending", "paid", "overdue"].includes(status)) {
                response.status(400).json({ success: false, message: "Invalid EMI status." });
                return;
            }
            payload.status = status;
        }
        if (request.body.paid_date !== undefined) payload.paid_date = String(request.body.paid_date || "").trim() || null;
        if (payload.emi_number !== undefined && (!payload.emi_number || payload.emi_number < 1)) {
            response.status(400).json({ success: false, message: "Valid emi_number is required." });
            return;
        }
        if (payload.amount !== undefined && (!Number.isFinite(payload.amount) || payload.amount < 0)) {
            response.status(400).json({ success: false, message: "Valid EMI amount is required." });
            return;
        }
        const result = await client.from("emis").update(payload).eq("id", emiId).eq("student_id", studentId).select(EMI_COLUMNS).maybeSingle();
        if (result.error) throw result.error;
        if (!result.data) {
            response.status(404).json({ success: false, message: "EMI record was not found for this student." });
            return;
        }
        const studentResult = await client.from("students").select(STUDENT_COLUMNS).eq("id", studentId).maybeSingle();
        if (studentResult.error) throw studentResult.error;
        const syncedStudent = studentResult.data ? await syncStudentOverdueStatus(client, studentResult.data) : null;
        response.json({ success: true, message: "EMI updated.", emi: result.data, student: syncedStudent ? sanitizeStudent(syncedStudent) : null });
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not update EMI.", error);
    }
});

app.delete("/api/admin/emis/:id", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const client = getSupabaseClient();
        const emiId = String(request.params.id || "").trim();
        const studentId = String(request.body.student_id || request.query.student_id || "").trim();
        if (!emiId) {
            response.status(400).json({ success: false, message: "EMI id is required." });
            return;
        }
        if (!studentId) {
            response.status(400).json({ success: false, message: "student_id is required." });
            return;
        }
        const emiResult = await client.from("emis").select("id, student_id, payment_id").eq("id", emiId).eq("student_id", studentId).maybeSingle();
        if (emiResult.error) throw emiResult.error;
        if (!emiResult.data) {
            response.status(404).json({ success: false, message: "EMI record was not found for this student." });
            return;
        }
        const paymentId = emiResult.data && emiResult.data.payment_id;
        if (paymentId) {
            const paymentCheck = await client.from("payments").select("id").eq("emi_id", paymentId).limit(1);
            if (paymentCheck.error) throw paymentCheck.error;
            if (paymentCheck.data && paymentCheck.data.length) {
                response.status(409).json({ success: false, message: "This EMI has payment history. Mark it paid/adjust it instead of deleting." });
                return;
            }
        }
        const result = await client.from("emis").delete().eq("id", emiId).eq("student_id", studentId).select("id").single();
        if (result.error) throw result.error;
        const studentResult = await client.from("students").select(STUDENT_COLUMNS).eq("id", studentId).maybeSingle();
        if (studentResult.error) throw studentResult.error;
        const syncedStudent = studentResult.data ? await syncStudentOverdueStatus(client, studentResult.data) : null;
        response.json({ success: true, message: "EMI deleted.", id: result.data && result.data.id, student: syncedStudent ? sanitizeStudent(syncedStudent) : null });
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not delete EMI.", error);
    }
});

app.get("/api/admin/payments", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const client = getSupabaseClient();
        const pageSettings = getPageSettings(request, { limit: 25, max: 200 });
        let query = client.from("payments").select(PAYMENT_COLUMNS, { count: "exact" });
        if (request.query.student_id) query = query.eq("student_id", String(request.query.student_id));
        query = applyIlikeOr(query, ["student_id", "payment_mode", "transaction_id", "remark"], request.query.search);
        const result = await query.order("payment_date", { ascending: false }).range(pageSettings.from, pageSettings.to);
        if (result.error) throw result.error;
        sendPaged(response, result.data || [], result.count, pageSettings);
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not load payments.", error);
    }
});

app.get("/api/admin/announcements", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const client = getSupabaseClient();
        const pageSettings = getPageSettings(request, { limit: 25, max: 100 });
        let query = client.from("announcements").select(ANNOUNCEMENT_COLUMNS, { count: "exact" });
        query = applyIlikeOr(query, ["title", "message", "content", "target_courses"], request.query.search);
        const result = await query.order("created_at", { ascending: false }).range(pageSettings.from, pageSettings.to);
        if (result.error) throw result.error;
        sendPaged(response, result.data || [], result.count, pageSettings);
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not load announcements.", error);
    }
});

app.get("/api/admin/student-report", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const client = getSupabaseClient();
        const pageSettings = getPageSettings(request, { limit: 25, max: 100 });
        let studentQuery = client.from("students").select(STUDENT_ADMIN_COLUMNS, { count: "exact" });
        if (request.query.course_id) studentQuery = studentQuery.eq("course_id", String(request.query.course_id));
        if (request.query.batch_id) studentQuery = studentQuery.eq("batch_id", String(request.query.batch_id));
        studentQuery = applyIlikeOr(studentQuery, ["id", "name", "course", "batch"], request.query.search);
        const studentResult = await studentQuery.order("id", { ascending: false }).range(pageSettings.from, pageSettings.to);
        if (studentResult.error) throw studentResult.error;
        const students = studentResult.data || [];
        const studentIds = students.map(function (student) { return student.id; }).filter(Boolean);
        const feeResult = studentIds.length
            ? await client.from("student_fees").select(STUDENT_FEE_COLUMNS).in("student_id", studentIds)
            : { data: [], error: null };
        if (feeResult.error) throw feeResult.error;
        const feeByStudent = {};
        (feeResult.data || []).forEach(function (fee) {
            feeByStudent[String(fee.student_id)] = fee;
        });
        const rows = students.map(function (student) {
            return { student: student, fees: feeByStudent[String(student.id)] || {} };
        });
        sendPaged(response, rows, studentResult.count, pageSettings);
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not load student report.", error);
    }
});

app.post("/api/r2/delete", requireAdminMiddleware, require("./api/r2/delete"));
app.get("/api/r2/sign", requireAdminMiddleware, require("./api/r2/sign"));
app.get("/api/r2/test", requireAdminMiddleware, require("./api/r2/test"));
app.get("/api/r2/credentials", requireAdminMiddleware, require("./api/r2/credentials"));
app.get("/api/r2/list", requireAdminMiddleware, require("./api/r2/list"));

app.get("/api/public/courses/:slug", async function (request, response) {
    const slug = String(request.params.slug || "").trim().toLowerCase();
    if (!isValidCourseSlug(slug)) {
        response.status(400).json({ success: false, message: "Invalid course URL." });
        return;
    }
    try {
        const client = getSupabaseClient();
        const result = await findPublicCourseBySlug(client, slug);
        if (!result.course) {
            response.status(404).json({ success: false, message: "Course was not found." });
            return;
        }
        const related = result.courses
            .filter(function (course) { return course.id !== result.course.id; })
            .sort(function (a, b) {
                const sameA = a.category === result.course.category ? 0 : 1;
                const sameB = b.category === result.course.category ? 0 : 1;
                return sameA - sameB || a.title.localeCompare(b.title);
            })
            .slice(0, 4);
        response.json({
            success: true,
            course: result.course,
            categories: buildCategoryCounts(result.courses),
            related: related,
            auth: {
                login: "login.html",
                studentDashboard: "dashboard.html",
                adminDashboard: "admin.html"
            },
            enrollment: {
                available: false,
                actionLabel: "GET STARTED",
                reason: "Submit your details and our team will contact you with course information."
            }
        });
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not load course.", error, { slug: slug });
    }
});

app.get("/api/public/page-data", async function (request, response) {
    response.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    const pagePath = String(request.query.path || "/").replace(/\/+$/, "") || "/";
    try {
        const client = getSupabaseClient();
        const courses = mergeCatalogCourses(await loadPublicCourseRows(client));
        const skillCategories = PUBLIC_SKILL_CATEGORIES.map(function (category) {
            return Object.assign({}, category, { count: coursesForCategory(courses, category.title).length });
        });
        const competitionCategories = PUBLIC_COMPETITION_CATEGORIES.map(function (category) {
            return Object.assign({}, category, { count: coursesForCategory(courses, category.title).length });
        });
        const base = {
            success: true,
            path: pagePath,
            skillCategories: skillCategories,
            competitionCategories: competitionCategories,
            services: PUBLIC_SERVICES,
            gallery: [
                { src: "/assets/images/banners/academy-computer-lab-1.png", title: "Computer Lab", category: "Computer Lab" },
                { src: "/assets/images/banners/academy-computer-lab-2.png", title: "Classroom Training", category: "Classroom" },
                { src: "/assets/images/banners/academy-computer-lab-3.png", title: "Student Activity", category: "Student Activity" },
                { src: "/assets/images/gallery/academy-training-1.png", title: "Practical Training", category: "Classroom" },
                { src: "/assets/images/gallery/academy-training-2.png", title: "IT Training", category: "Computer Lab" },
                { src: "/assets/images/gallery/academy-training-3.png", title: "Academy Session", category: "Event" }
            ]
        };
        if (pagePath === "/skill-courses") {
            response.json(Object.assign(base, {
                pageType: "course-listing",
                title: "Skill Courses",
                eyebrow: "Our Skill Courses",
                description: "Choose from basic, diploma and advanced diploma computer programs.",
                courses: courses.filter(function (course) { return /Programs$/.test(course.category); }),
                categories: skillCategories,
                mode: "skill"
            }));
            return;
        }
        if (pagePath.indexOf("/skill-courses/") === 0) {
            const slug = pagePath.split("/").pop();
            const category = categoryBySlug(PUBLIC_SKILL_CATEGORIES, slug);
            if (!category) { response.status(404).json({ success: false, message: "Category was not found." }); return; }
            response.json(Object.assign(base, {
                pageType: "course-category",
                title: category.title,
                eyebrow: "Skill Course Category",
                description: category.description,
                category: Object.assign({}, category, { count: coursesForCategory(courses, category.title).length }),
                courses: coursesForCategory(courses, category.title),
                categories: skillCategories,
                mode: "skill"
            }));
            return;
        }
        if (pagePath === "/competition-courses") {
            response.json(Object.assign(base, {
                pageType: "course-listing",
                title: "Competition Courses",
                eyebrow: "Exam Preparation",
                description: "Prepare for teaching, Rajasthan government and central government exams.",
                courses: courses.filter(function (course) { return /Exams$/.test(course.category); }),
                categories: competitionCategories,
                mode: "competition"
            }));
            return;
        }
        if (pagePath.indexOf("/competition-courses/") === 0) {
            const slug = pagePath.split("/").pop();
            const category = categoryBySlug(PUBLIC_COMPETITION_CATEGORIES, slug);
            if (!category) { response.status(404).json({ success: false, message: "Category was not found." }); return; }
            response.json(Object.assign(base, {
                pageType: "course-category",
                title: category.title,
                eyebrow: "Competition Course Category",
                description: category.description,
                category: Object.assign({}, category, { count: coursesForCategory(courses, category.title).length }),
                courses: coursesForCategory(courses, category.title),
                categories: competitionCategories,
                mode: "competition"
            }));
            return;
        }
        if (pagePath === "/services") {
            response.json(Object.assign(base, {
                pageType: "services",
                title: "Our Services",
                eyebrow: "Professional Services",
                description: "Complete digital, accounting and IT service support for students and businesses."
            }));
            return;
        }
        if (pagePath.indexOf("/services/") === 0) {
            const service = findService(pagePath.split("/").pop());
            if (!service) { response.status(404).json({ success: false, message: "Service was not found." }); return; }
            response.json(Object.assign(base, {
                pageType: "service-detail",
                title: service.title,
                eyebrow: "Service Detail",
                description: service.description,
                service: service,
                related: PUBLIC_SERVICES.filter(function (item) { return item.slug !== service.slug; }).slice(0, 4)
            }));
            return;
        }
        const simplePages = {
            "/course-gallery": ["gallery", "Course Gallery", "Academy Gallery", "Classroom, computer lab and student activity images."],
            "/contact": ["contact", "Contact Us", "Get In Touch", "Contact Vinayak Academy & IT Solution for courses and services."],
            "/apply-now": ["apply", "Course Enquiry", "Enquiry", "Tell us which course you are interested in. Our team will contact you soon."],
            "/get-started": ["get-started", "Start Your Learning Journey", "GET STARTED", "Choose your course and submit your details. Our team will contact you with admission and course information."],
            "/enquiry": ["enquiry", "General Enquiry", "ENQUIRY", "Send us your question and our team will contact you soon."],
            "/about": ["about", "About Us", "Founded in 2017", "Learn about Vinayak Academy & IT Solution, our mission and values."],
            "/privacy-policy": ["legal", "Privacy Policy", "Owner Review Required", "Draft privacy policy for Vinayak Academy & IT Solution."],
            "/terms-and-conditions": ["legal", "Terms and Conditions", "Owner Review Required", "Draft terms for Vinayak Academy & IT Solution."]
        };
        if (simplePages[pagePath]) {
            const item = simplePages[pagePath];
            const enquiryConfig = pagePath === "/enquiry" ? await getEnquiryFormConfig(client) : null;
            const activeEnquiryCourses = courses.filter(function (course) {
                const raw = course.raw || course;
                return raw.is_active !== false && !["inactive", "disabled", "archived"].includes(String(raw.status || raw.course_status || "active").toLowerCase());
            });
            const enquiryCourses = enquiryConfig && !enquiryConfig.all_courses
                ? activeEnquiryCourses.filter(function (course) { return enquiryConfig.course_ids.map(String).includes(String(course.id)); })
                : activeEnquiryCourses;
            response.json(Object.assign(base, {
                pageType: item[0],
                title: item[1],
                eyebrow: item[2],
                description: item[3],
                courses: pagePath === "/enquiry" ? enquiryCourses : courses,
                enquiryConfig: enquiryConfig
            }));
            return;
        }
        response.status(404).json({ success: false, message: "Public page was not found." });
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not load public page.", error, { path: pagePath });
    }
});

app.get("/courses/:slug", async function (request, response) {
    const slug = String(request.params.slug || "").trim().toLowerCase();
    if (!isValidCourseSlug(slug)) {
        response.status(404).sendFile(path.join(__dirname, "course-detail.html"));
        return;
    }
    try {
        const client = getSupabaseClient();
        const result = await findPublicCourseBySlug(client, slug);
        if (!result.course) {
            response.status(404).sendFile(path.join(__dirname, "course-detail.html"));
            return;
        }
        response.sendFile(path.join(__dirname, "course-detail.html"));
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not load course page.", error, { slug: slug });
    }
});

app.get(["/skill-courses.html", "/competition-courses.html", "/services.html", "/course-gallery.html", "/contact.html"], function (request, response) {
    const clean = request.path.replace(/\.html$/i, "");
    response.redirect(301, clean);
});

app.get("/gallery", function (request, response) {
    response.redirect(301, "/course-gallery");
});

app.get("/apply-now", function (request, response) {
    const queryStart = request.originalUrl.indexOf("?");
    const query = queryStart >= 0 ? request.originalUrl.slice(queryStart) : "";
    response.redirect(301, "/get-started" + query);
});

app.get([
    "/skill-courses",
    "/skill-courses/:categorySlug",
    "/competition-courses",
    "/competition-courses/:categorySlug",
    "/services",
    "/services/:serviceSlug",
    "/course-gallery",
    "/contact",
    "/get-started",
    "/enquiry",
    "/about",
    "/privacy-policy",
    "/terms-and-conditions"
], function (request, response) {
    const publicPath = request.path.replace(/\/+$/, "") || "/";
    if (publicPath.indexOf("/skill-courses/") === 0 && !categoryBySlug(PUBLIC_SKILL_CATEGORIES, publicPath.split("/").pop())) {
        publicPageNotFound(response);
        return;
    }
    if (publicPath.indexOf("/competition-courses/") === 0 && !categoryBySlug(PUBLIC_COMPETITION_CATEGORIES, publicPath.split("/").pop())) {
        publicPageNotFound(response);
        return;
    }
    if (publicPath.indexOf("/services/") === 0 && !findService(publicPath.split("/").pop())) {
        publicPageNotFound(response);
        return;
    }
    response.sendFile(path.join(__dirname, "public-page.html"));
});

app.get("/api/public/form-config", function (request, response) {
    response.json({
        success: true,
        turnstile_site_key: String(process.env.TURNSTILE_SITE_KEY || "").trim(),
        captcha_enabled: Boolean(String(process.env.TURNSTILE_SECRET_KEY || "").trim()),
        otp_enabled: Boolean(String(process.env.OTP_SMS_ENDPOINT || "").trim() || (process.env.OTP_DEV_MODE === "true" && process.env.NODE_ENV !== "production"))
    });
});

const DEFAULT_ENQUIRY_FORM_CONFIG = {
    title: "General Enquiry",
    description: "Send us your question and our team will contact you soon.",
    is_active: true,
    fields: [
        { key: "name", label: "Name", type: "text", required: true },
        { key: "phone", label: "Mobile Number", type: "tel", required: true },
        { key: "email", label: "Email", type: "email", required: false },
        { key: "subject", label: "Subject", type: "text", required: true },
        { key: "enquiry_type_option", label: "Enquiry Type", type: "select", required: true, options: ["Course Information", "Fees", "Admission", "Other"] },
        { key: "message", label: "Message", type: "textarea", required: true }
    ], all_courses: true, course_ids: []
};
const ENQUIRY_FORM_CONFIG_FILE = path.join(__dirname, ".runtime", "enquiry-form-config.json");

function readLocalEnquiryFormConfig() {
    try {
        if (!fs.existsSync(ENQUIRY_FORM_CONFIG_FILE)) return null;
        return JSON.parse(fs.readFileSync(ENQUIRY_FORM_CONFIG_FILE, "utf8"));
    } catch (error) {
        console.error("Could not read local enquiry form config", error.message);
        return null;
    }
}

function writeLocalEnquiryFormConfig(config) {
    fs.mkdirSync(path.dirname(ENQUIRY_FORM_CONFIG_FILE), { recursive: true });
    fs.writeFileSync(ENQUIRY_FORM_CONFIG_FILE, JSON.stringify(config, null, 2), "utf8");
}

async function getEnquiryFormConfig(client) {
    const localConfig = readLocalEnquiryFormConfig();
    if (localConfig) return Object.assign({}, DEFAULT_ENQUIRY_FORM_CONFIG, localConfig);
    const result = await client.from("enquiry_form_configs").select("title, description, is_active, fields, all_courses, course_ids").eq("id", true).maybeSingle();
    if (result.error) {
        if (/relation .* does not exist|schema cache/i.test(result.error.message || "")) return readLocalEnquiryFormConfig() || DEFAULT_ENQUIRY_FORM_CONFIG;
        if (/column .*description|column .*is_active/i.test(result.error.message || "")) {
            const legacy = await client.from("enquiry_form_configs").select("title, fields, all_courses, course_ids").eq("id", true).maybeSingle();
            if (!legacy.error) return Object.assign({}, DEFAULT_ENQUIRY_FORM_CONFIG, legacy.data || {});
        }
        return readLocalEnquiryFormConfig() || DEFAULT_ENQUIRY_FORM_CONFIG;
    }
    return Object.assign({}, DEFAULT_ENQUIRY_FORM_CONFIG, result.data || readLocalEnquiryFormConfig() || {});
}

app.get("/api/admin/enquiry-form-config", requireAdminMiddleware, async function (request, response) {
    try { response.json({ success: true, config: await getEnquiryFormConfig(getSupabaseClient()) }); }
    catch (error) { sendApiError(response, 500, "Could not load enquiry form settings.", error); }
});

app.patch("/api/admin/enquiry-form-config", requireAdminMiddleware, async function (request, response) {
    try {
        const body = request.body || {};
        const allowedTypes = ["text", "email", "tel", "number", "textarea", "select", "checkbox", "radio", "date"];
        const seenKeys = new Set();
        const fields = Array.isArray(body.fields) ? body.fields.map(function (field) {
            const key = formString(field.key, 60).replace(/[^a-zA-Z0-9_]/g, "_").toLowerCase();
            return { key: key, label: formString(field.label, 120), type: allowedTypes.includes(field.type) ? field.type : "text", required: Boolean(field.required), visible: field.visible !== false, options: Array.isArray(field.options) ? field.options.map(function (x) { return formString(x, 100); }).filter(Boolean).slice(0, 50) : [] };
        }).filter(function (field) { if (!field.key || !field.label || seenKeys.has(field.key)) return false; seenKeys.add(field.key); return true; }).slice(0, 30) : DEFAULT_ENQUIRY_FORM_CONFIG.fields;
        const payload = { id: true, title: formString(body.title, 120) || "General Enquiry", description: formString(body.description, 500), is_active: body.is_active !== false, fields: fields, all_courses: Boolean(body.all_courses), course_ids: Array.isArray(body.course_ids) ? body.course_ids.filter(function (id) { return /^[0-9a-f-]{36}$/i.test(String(id)); }).slice(0, 200) : [], updated_at: new Date().toISOString() };
        let result = await getSupabaseClient().from("enquiry_form_configs").upsert(payload).select("title, description, is_active, fields, all_courses, course_ids").single();
        if (result.error && /column .*description|column .*is_active/i.test(result.error.message || "")) {
            const legacyPayload = { id: true, title: payload.title, fields: payload.fields, all_courses: payload.all_courses, course_ids: payload.course_ids, updated_at: payload.updated_at };
            result = await getSupabaseClient().from("enquiry_form_configs").upsert(legacyPayload).select("title, fields, all_courses, course_ids").single();
        }
        if (result.error) {
            const localConfig = Object.assign({}, DEFAULT_ENQUIRY_FORM_CONFIG, payload);
            writeLocalEnquiryFormConfig(localConfig);
            response.json({ success: true, storage: "server_fallback", config: localConfig, message: "Saved on the application server. Database sync is unavailable until Supabase write access is restored." });
            return;
        }
        writeLocalEnquiryFormConfig(result.data);
        response.json({ success: true, config: result.data });
    } catch (error) {
        try {
            const body = request.body || {};
            const localConfig = Object.assign({}, DEFAULT_ENQUIRY_FORM_CONFIG, { title: formString(body.title, 120) || "General Enquiry", description: formString(body.description, 500), is_active: body.is_active !== false, fields: Array.isArray(body.fields) ? body.fields : DEFAULT_ENQUIRY_FORM_CONFIG.fields, all_courses: Boolean(body.all_courses), course_ids: Array.isArray(body.course_ids) ? body.course_ids : [] });
            writeLocalEnquiryFormConfig(localConfig);
            response.json({ success: true, storage: "server_fallback", config: localConfig, message: "Saved on the application server." });
        } catch (fallbackError) { sendApiError(response, 400, "Could not save enquiry form settings.", fallbackError); }
    }
});

app.get("/api/public/admission-config", async function (request, response) {
    try {
        const client = getSupabaseClient();
        const courses = mergeCatalogCourses(await loadPublicCourseRows(client));
        const batches = await getPublicBatches(client, "");
        response.json({
            success: true,
            courses: courses,
            batches: batches.map(function (batch) {
                return {
                    id: batch.id,
                    course_id: batch.course_id,
                    name: batch.batch_name,
                    timing: batch.timing || "",
                    status: batch.status || "Active"
                };
            }),
            admission_fee_default: Number(process.env.PUBLIC_ADMISSION_FEE_DEFAULT || 0),
            max_emi_count: Number(process.env.PUBLIC_MAX_EMI_COUNT || 12)
        });
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not load admission configuration.", error);
    }
});

app.post("/api/public/otp/send", async function (request, response) {
    if (!rateLimitPublicForm(request, "otp-send", 5, 10 * 60 * 1000)) {
        response.status(429).json({ success: false, message: "Please wait before requesting another OTP." });
        return;
    }
    cleanupOtpStores();
    const mobile = normalizePhone(request.body.mobile);
    if (!isIndianMobile(mobile)) {
        response.status(400).json({ success: false, message: "Enter a valid 10-digit Indian mobile number." });
        return;
    }
    const existing = OTP_CHALLENGES.get(mobile);
    if (existing && Date.now() - existing.sentAt < OTP_RESEND_MS) {
        response.status(429).json({ success: false, message: "Please wait before resending OTP." });
        return;
    }
    const otp = String(crypto.randomInt(100000, 1000000));
    const salt = crypto.randomBytes(12).toString("hex");
    try {
        await sendOtpMessage(mobile, otp);
        OTP_CHALLENGES.set(mobile, {
            hash: createOtpHash(otp, salt),
            salt: salt,
            attempts: 0,
            sentAt: Date.now(),
            expiresAt: Date.now() + OTP_EXPIRY_MS
        });
        response.json({
            success: true,
            message: "OTP sent successfully.",
            expires_in_seconds: Math.floor(OTP_EXPIRY_MS / 1000),
            resend_after_seconds: Math.floor(OTP_RESEND_MS / 1000)
        });
    } catch (error) {
        sendApiError(response, 503, "OTP could not be sent right now. Please call the academy.", error);
    }
});

app.post("/api/public/admissions", async function (request, response) {
    response.status(410).json({
        success: false,
        message: "Direct public admission is disabled. Please use Get Started so an admin can review and approve the application."
    });
    return;
    if (!rateLimitPublicForm(request, "public-admission", 3, 15 * 60 * 1000)) {
        response.status(429).json({ success: false, message: "Please wait before submitting another admission." });
        return;
    }

    const payload = {
        student_name: formString(request.body.student_name, 120),
        guardian_name: formString(request.body.guardian_name, 120),
        mobile: normalizePhone(request.body.mobile),
        alternate_mobile: normalizePhone(request.body.alternate_mobile),
        email: formString(request.body.email, 160),
        date_of_birth: formString(request.body.date_of_birth, 30),
        gender: formString(request.body.gender, 40),
        address: formString(request.body.address, 400),
        city: formString(request.body.city, 80),
        state: formString(request.body.state, 80),
        pin_code: formString(request.body.pin_code, 20),
        education_qualification: formString(request.body.education_qualification, 160),
        selected_course: formString(request.body.selected_course, 160),
        batch_id: formString(request.body.batch_id, 120),
        admission_fee: Number(request.body.admission_fee || process.env.PUBLIC_ADMISSION_FEE_DEFAULT || 0),
        emi_count: Math.floor(Number(request.body.emi_count || 1)),
        first_due_date: formString(request.body.first_due_date, 30),
        mobile_verification_token: formString(request.body.mobile_verification_token, 120),
        turnstile_token: formString(request.body["cf-turnstile-response"] || request.body.turnstile_token, 3000),
        consent: Boolean(request.body.consent)
    };

    if (!payload.student_name || !payload.guardian_name || !isIndianMobile(payload.mobile) || !payload.address || !payload.city || !payload.state || !payload.pin_code || !payload.education_qualification || !payload.selected_course || !payload.batch_id || !payload.consent) {
        response.status(400).json({ success: false, message: "Complete all required admission details before submitting." });
        return;
    }
    if (payload.email && !isValidEmail(payload.email)) {
        response.status(400).json({ success: false, message: "Enter a valid email address." });
        return;
    }
    if (!isValidDateInput(payload.date_of_birth)) {
        response.status(400).json({ success: false, message: "Enter a valid date of birth." });
        return;
    }
    if (payload.alternate_mobile && !isIndianMobile(payload.alternate_mobile)) {
        response.status(400).json({ success: false, message: "Enter a valid alternate mobile number." });
        return;
    }
    if (!/^\d{6}$/.test(payload.pin_code)) {
        response.status(400).json({ success: false, message: "Enter a valid 6-digit PIN code." });
        return;
    }
    if (payload.gender && !["Female", "Male", "Other"].includes(payload.gender)) {
        response.status(400).json({ success: false, message: "Select a valid gender." });
        return;
    }
    if (!hasVerifiedMobileToken(payload.mobile, payload.mobile_verification_token)) {
        response.status(400).json({ success: false, message: "Please verify your mobile number before submitting admission." });
        return;
    }

    try {
        const captcha = await verifyTurnstileToken(payload.turnstile_token, request);
        if (!captcha.ok) {
            response.status(400).json({ success: false, message: "CAPTCHA verification failed. Please try again." });
            return;
        }
        const client = getSupabaseClient();
        const course = await resolvePublicCourse(client, payload.selected_course);
        if (!course) {
            response.status(400).json({ success: false, message: "Selected course is not available." });
            return;
        }
        const courseDbId = /^[0-9a-f-]{36}$/i.test(String(course.id || "")) ? course.id : "";
        const batches = await getPublicBatches(client, courseDbId);
        const batch = batches.find(function (item) {
            return String(item.id) === payload.batch_id;
        });
        if (!batch) {
            response.status(400).json({ success: false, message: "Selected batch is not available for this course." });
            return;
        }

        let duplicateQuery = client
            .from("students")
            .select("id, mobile, course_id, course")
            .eq("mobile", payload.mobile);
        duplicateQuery = courseDbId ? duplicateQuery.eq("course_id", courseDbId) : duplicateQuery.eq("course", course.title);
        const duplicate = await duplicateQuery.limit(1);
        if (duplicate.error) throw duplicate.error;
        if (duplicate.data && duplicate.data.length) {
            response.status(409).json({ success: false, message: "A student admission already exists for this mobile and course.", student_id: duplicate.data[0].id });
            return;
        }

        const totalFee = Math.max(Number(course.price || 0), 0);
        const admissionFee = Math.max(0, Math.min(Number.isFinite(payload.admission_fee) ? payload.admission_fee : 0, totalFee));
        const remainingFee = Math.max(totalFee - admissionFee, 0);
        const maxEmiCount = Math.max(1, Number(process.env.PUBLIC_MAX_EMI_COUNT || 12));
        const emiCount = Math.max(1, Math.min(payload.emi_count || 1, maxEmiCount));
        if (remainingFee > 0 && !payload.first_due_date) {
            response.status(400).json({ success: false, message: "First EMI due date is required when fee is pending." });
            return;
        }

        const studentId = await generateUniqueStudentId(client);
        const password = generateStudentPassword(payload.mobile);
        const address = [payload.address, payload.city, payload.state, payload.pin_code].filter(Boolean).join(", ");
        const firstDue = remainingFee > 0 ? payload.first_due_date : null;
        const studentPayload = {
            id: studentId,
            password: hashPassword(password),
            name: payload.student_name,
            student_name: payload.student_name,
            father_name: payload.guardian_name,
            mobile: payload.mobile,
            alternate_mobile: payload.alternate_mobile || null,
            email: payload.email || null,
            address: address,
            course: course.title,
            course_id: courseDbId || null,
            batch_id: batch.id,
            batch: batch.batch_name || "",
            admission_date: new Date().toISOString().slice(0, 10),
            course_duration: course.duration || "",
            account_status: "active",
            fees_status: remainingFee > 0 ? "due" : "paid",
            due_date: firstDue,
            payment_note: [
                "Online admission created from public GET STARTED flow.",
                payload.date_of_birth ? "DOB: " + payload.date_of_birth + "." : "",
                payload.gender ? "Gender: " + payload.gender + "." : "",
                payload.education_qualification ? "Education: " + payload.education_qualification + "." : ""
            ].filter(Boolean).join(" ")
        };
        const feePayload = {
            student_id: studentId,
            total_fee: totalFee,
            admission_fee: admissionFee,
            remaining_fee: remainingFee,
            total_emis: remainingFee > 0 ? emiCount : 0,
            paid_amount: admissionFee,
            status: remainingFee > 0 ? "pending" : "paid"
        };
        const emiRows = [];
        if (remainingFee > 0) {
            const baseAmount = Math.floor((remainingFee / emiCount) * 100) / 100;
            let allocated = 0;
            for (let index = 0; index < emiCount; index += 1) {
                const amount = index === emiCount - 1 ? Number((remainingFee - allocated).toFixed(2)) : baseAmount;
                allocated += amount;
                emiRows.push({
                    student_id: studentId,
                    emi_number: index + 1,
                    amount: amount,
                    due_date: addMonths(firstDue, index),
                    paid_date: null,
                    status: "pending"
                });
            }
        }

        let studentCreated = false;
        try {
            if (!hasVerifiedMobileToken(payload.mobile, payload.mobile_verification_token)) {
                response.status(400).json({ success: false, message: "Please verify your mobile number before submitting admission." });
                return;
            }
            const studentResult = await insertStudentWithFallback(client, studentPayload);
            if (studentResult.error) throw studentResult.error;
            studentCreated = true;
            const feeResult = await client.from("student_fees").insert([feePayload]);
            if (feeResult.error) throw feeResult.error;
            if (emiRows.length) {
                const emiResult = await client.from("emis").insert(emiRows);
                if (emiResult.error) throw emiResult.error;
            }
            consumeVerifiedMobileToken(payload.mobile, payload.mobile_verification_token);
        } catch (error) {
            if (studentCreated) {
                await client.from("emis").delete().eq("student_id", studentId);
                await client.from("student_fees").delete().eq("student_id", studentId);
                await client.from("students").delete().eq("id", studentId);
            }
            throw error;
        }

        response.status(201).json({
            success: true,
            message: "Admission completed successfully.",
            student_id: studentId,
            password: password,
            course: course.title,
            batch: batch.batch_name || "",
            total_fee: totalFee,
            admission_fee: admissionFee,
            remaining_fee: remainingFee,
            emi_count: emiRows.length
        });
    } catch (error) {
        sendApiError(response, 500, error.message || "Admission could not be completed right now.", error);
    }
});

app.post("/api/public/otp/verify", function (request, response) {
    if (!rateLimitPublicForm(request, "otp-verify", 12, 10 * 60 * 1000)) {
        response.status(429).json({ success: false, message: "Too many OTP attempts. Please try later." });
        return;
    }
    const mobile = normalizePhone(request.body.mobile);
    const otp = formString(request.body.otp, 12).replace(/\D/g, "");
    const entry = OTP_CHALLENGES.get(mobile);
    if (!isIndianMobile(mobile) || !entry) {
        response.status(400).json({ success: false, message: "Request OTP again before verification." });
        return;
    }
    if (entry.expiresAt < Date.now()) {
        OTP_CHALLENGES.delete(mobile);
        response.status(400).json({ success: false, message: "OTP expired. Please request a new OTP." });
        return;
    }
    if (entry.attempts >= OTP_MAX_ATTEMPTS) {
        OTP_CHALLENGES.delete(mobile);
        response.status(429).json({ success: false, message: "Too many wrong OTP attempts. Please request a new OTP." });
        return;
    }
    entry.attempts += 1;
    if (createOtpHash(otp, entry.salt) !== entry.hash) {
        response.status(400).json({ success: false, message: "Wrong OTP. Please try again." });
        return;
    }
    OTP_CHALLENGES.delete(mobile);
    const token = crypto.randomBytes(32).toString("hex");
    OTP_VERIFIED_TOKENS.set(token, { mobile: mobile, expiresAt: Date.now() + OTP_VERIFIED_MS });
    response.json({
        success: true,
        message: "Mobile Number Verified",
        mobile_verification_token: token,
        expires_in_seconds: Math.floor(OTP_VERIFIED_MS / 1000)
    });
});

app.post("/api/public/contact", async function (request, response) {
    if (!rateLimitPublicForm(request, "contact", 5, 10 * 60 * 1000)) {
        response.status(429).json({ success: false, message: "Please wait before submitting another enquiry." });
        return;
    }
    const payload = {
        name: formString(request.body.name, 120),
        phone: formString(request.body.phone, 30),
        email: formString(request.body.email, 160),
        subject: formString(request.body.subject, 180),
        message: formString(request.body.message, 1200),
        source: "public_contact"
    };
    if (!payload.name || !/^[0-9+\-\s]{8,18}$/.test(payload.phone) || !payload.message) {
        response.status(400).json({ success: false, message: "Name, valid phone and message are required." });
        return;
    }
    try {
        const result = await getSupabaseClient().from("enquiries").insert([payload]).select("id").single();
        if (result.error) throw result.error;
        response.json({ success: true, message: "Thank you. We will contact you soon.", id: result.data && result.data.id });
    } catch (error) {
        sendApiError(response, 503, "Enquiry storage table is not available. Apply the public forms SQL migration.", error);
    }
});

app.post("/api/public/enquiry", async function (request, response) {
    if (!rateLimitPublicForm(request, "general-enquiry", 4, 10 * 60 * 1000)) {
        response.status(429).json({ success: false, message: "Please wait before submitting another enquiry." });
        return;
    }
    const payload = {
        name: formString(request.body.name, 120),
        phone: normalizePhone(request.body.phone),
        email: formString(request.body.email, 160),
        subject: formString(request.body.subject, 180),
        enquiry_type_option: formString(request.body.enquiry_type_option, 80),
        message: formString(request.body.message, 1200),
        consent: Boolean(request.body.consent)
    };
    const rawPhoneDigits = String(request.body.phone || "").replace(/\D/g, "");
    if (!/^\d{10}$/.test(rawPhoneDigits) || !isIndianMobile(rawPhoneDigits)) {
        response.status(400).json({ success: false, message: "Mobile number must be exactly 10 digits and start with 6, 7, 8 or 9." });
        return;
    }
    let formConfig = DEFAULT_ENQUIRY_FORM_CONFIG;
    try { formConfig = await getEnquiryFormConfig(getSupabaseClient()); } catch (error) {}
    const requiredKeys = (formConfig.fields || []).filter(function (field) { return field.required; }).map(function (field) { return field.key; });
    const missing = requiredKeys.filter(function (key) { return !formString(request.body[key], 1200); });
    if (missing.length || !payload.consent) {
        response.status(400).json({ success: false, message: "Please fill all required fields and accept consent." });
        return;
    }
    const allowedTypes = (formConfig.fields || []).find(function (field) { return field.key === "enquiry_type_option"; });
    if (payload.enquiry_type_option && allowedTypes && Array.isArray(allowedTypes.options) && allowedTypes.options.length && !allowedTypes.options.includes(payload.enquiry_type_option)) {
        response.status(400).json({ success: false, message: "Select a valid enquiry type." });
        return;
    }
    if (payload.email && (!isValidEmail(payload.email) || !/^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(payload.email))) {
        response.status(400).json({ success: false, message: "Enter a valid email address." });
        return;
    }
    try {
        const client = getSupabaseClient();
        const enquiryNumber = await generateEnquiryNumber(client);
        const formData = {};
        (formConfig.fields || []).forEach(function (field) { const value = formString(request.body[field.key], 1200); if (value) formData[field.key] = value; });
        if (request.body.selected_course_name) formData.selected_course = formString(request.body.selected_course_name, 180);
        const insertPayload = {
            enquiry_number: enquiryNumber,
            enquiry_type: "general_enquiry",
            source: "enquiry",
            name: payload.name,
            phone: payload.phone,
            email: payload.email || null,
            subject: payload.subject,
            course_category: payload.enquiry_type_option,
            course_name_snapshot: formString(request.body.selected_course_name || request.body.selected_course, 180) || null,
            form_data: formData,
            message: payload.message,
            status: "new",
            priority: "normal",
            consent_given: true,
            ip_address: formString((request.ip || request.get("x-forwarded-for") || "").split(",")[0], 80),
            user_agent: formString(request.get("user-agent") || "", 300)
        };
        const result = await insertEnquiryWithFallback(client, insertPayload);
        if (result.error) throw result.error;
        response.json({
            success: true,
            message: "Enquiry submitted successfully.",
            enquiry_number: result.data.enquiry_number
        });
    } catch (error) {
        sendApiError(response, 503, "Enquiry could not be submitted right now. Please call the academy.", error);
    }
});

app.post("/api/public/get-started", async function (request, response) {
    if (!rateLimitPublicForm(request, "get-started", 5, 10 * 60 * 1000)) {
        response.status(429).json({ success: false, message: "Please wait before submitting another course request." });
        return;
    }
    const payload = {
        student_name: formString(request.body.student_name, 120),
        guardian_name: formString(request.body.guardian_name, 120),
        mobile: normalizePhone(request.body.mobile),
        alternate_mobile: normalizePhone(request.body.alternate_mobile),
        email: formString(request.body.email, 160),
        date_of_birth: formString(request.body.date_of_birth, 30),
        gender: formString(request.body.gender, 40),
        qualification: formString(request.body.qualification || request.body.education_qualification, 160),
        address: formString(request.body.address, 400),
        city: formString(request.body.city, 80),
        state: formString(request.body.state, 80),
        pin_code: formString(request.body.pin_code, 20),
        preferred_learning_mode: formString(request.body.preferred_learning_mode, 60),
        selected_course: formString(request.body.selected_course, 160),
        message: formString(request.body.message, 1200),
        mobile_verification_token: formString(request.body.mobile_verification_token, 120),
        turnstile_token: formString(request.body["cf-turnstile-response"] || request.body.turnstile_token, 3000),
        consent: Boolean(request.body.consent)
    };
    if (!payload.student_name || !payload.guardian_name || !isIndianMobile(payload.mobile) || !payload.selected_course || !payload.consent) {
        response.status(400).json({ success: false, message: "Student name, guardian name, valid mobile, interested course and consent are required." });
        return;
    }
    if (payload.email && !isValidEmail(payload.email)) {
        response.status(400).json({ success: false, message: "Enter a valid email address." });
        return;
    }
    if (payload.alternate_mobile && !isIndianMobile(payload.alternate_mobile)) {
        response.status(400).json({ success: false, message: "Enter a valid alternate mobile number." });
        return;
    }
    if (!isValidDateInput(payload.date_of_birth)) {
        response.status(400).json({ success: false, message: "Enter a valid date of birth." });
        return;
    }
    if (payload.gender && !["Female", "Male", "Other"].includes(payload.gender)) {
        response.status(400).json({ success: false, message: "Select a valid gender." });
        return;
    }
    if (payload.pin_code && !/^\d{6}$/.test(payload.pin_code)) {
        response.status(400).json({ success: false, message: "Enter a valid 6-digit PIN code." });
        return;
    }
    if (payload.preferred_learning_mode && !["Classroom", "Online", "Hybrid"].includes(payload.preferred_learning_mode)) {
        response.status(400).json({ success: false, message: "Select a valid learning mode." });
        return;
    }
    if (!hasVerifiedMobileToken(payload.mobile, payload.mobile_verification_token)) {
        response.status(400).json({ success: false, message: "Please verify your mobile number before submitting." });
        return;
    }
    try {
        const captcha = await verifyTurnstileToken(payload.turnstile_token, request);
        if (!captcha.ok) {
            response.status(400).json({ success: false, message: "CAPTCHA verification failed. Please try again." });
            return;
        }
        const client = getSupabaseClient();
        const course = await resolvePublicCourse(client, payload.selected_course);
        if (!course) {
            response.status(400).json({ success: false, message: "Selected course is not available." });
            return;
        }
        const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
        const duplicate = await client
            .from("enquiries")
            .select("id, enquiry_number")
            .eq("phone", payload.mobile)
            .eq("course_name_snapshot", course.title)
            .eq("source", "get_started")
            .gte("created_at", since)
            .limit(1);
        if (duplicate.error) throw duplicate.error;
        if (duplicate.data && duplicate.data.length) {
            consumeVerifiedMobileToken(payload.mobile, payload.mobile_verification_token);
            response.json({
                success: true,
                message: "Your details are already recorded.",
                enquiry_number: duplicate.data[0].enquiry_number,
                applicant_name: payload.student_name,
                course: course.title
            });
            return;
        }
        const enquiryNumber = await generateEnquiryNumber(client);
        const insertPayload = {
            enquiry_number: enquiryNumber,
            enquiry_type: "course_admission",
            source: "get_started",
            name: payload.student_name,
            father_guardian_name: payload.guardian_name || null,
            phone: payload.mobile,
            alternate_phone: payload.alternate_mobile || null,
            email: payload.email || null,
            date_of_birth: payload.date_of_birth || null,
            gender: payload.gender || null,
            qualification: payload.qualification || null,
            address: payload.address || null,
            city: payload.city || null,
            state: payload.state || null,
            pin_code: payload.pin_code || null,
            preferred_learning_mode: payload.preferred_learning_mode || null,
            course_category: course.category || null,
            course_id: /^[0-9a-f-]{36}$/i.test(String(course.id || "")) ? course.id : null,
            course_name_snapshot: course.title,
            mobile_verified: true,
            message: payload.message || null,
            status: "pending",
            priority: "normal",
            consent_given: true,
            ip_address: formString((request.ip || request.get("x-forwarded-for") || "").split(",")[0], 80),
            user_agent: formString(request.get("user-agent") || "", 300)
        };
        const result = await insertEnquiryWithFallback(client, insertPayload);
        if (result.error) throw result.error;
        consumeVerifiedMobileToken(payload.mobile, payload.mobile_verification_token);
        response.json({
            success: true,
            message: "Your details have been submitted successfully.",
            enquiry_number: result.data.enquiry_number,
            applicant_name: payload.student_name,
            course: course.title,
            contact: "+91-9950756514"
        });
    } catch (error) {
        sendApiError(response, 503, "Your details could not be submitted right now. Please call the academy.", error);
    }
});

app.post("/api/public/apply-now", async function (request, response) {
    if (!rateLimitPublicForm(request, "course-enquiry", 5, 10 * 60 * 1000)) {
        response.status(429).json({ success: false, message: "Please wait before submitting another enquiry." });
        return;
    }
    const payload = {
        student_name: formString(request.body.student_name, 120),
        guardian_name: formString(request.body.guardian_name, 120),
        mobile: normalizePhone(request.body.mobile),
        address: formString(request.body.address, 400),
        selected_course: formString(request.body.selected_course, 160),
        preferred_contact_time: formString(request.body.preferred_contact_time, 40),
        message: formString(request.body.message, 1200),
        mobile_verification_token: formString(request.body.mobile_verification_token, 120),
        turnstile_token: formString(request.body["cf-turnstile-response"] || request.body.turnstile_token, 3000),
        consent: Boolean(request.body.consent),
        status: "new"
    };
    if (!payload.student_name || !payload.guardian_name || !isIndianMobile(payload.mobile) || !payload.selected_course || !payload.address || !payload.consent) {
        response.status(400).json({ success: false, message: "Student name, guardian name, valid mobile, course, address/city and consent are required." });
        return;
    }
    if (!hasVerifiedMobileToken(payload.mobile, payload.mobile_verification_token)) {
        response.status(400).json({ success: false, message: "Please verify your mobile number before submitting." });
        return;
    }
    if (payload.preferred_contact_time && !["Anytime", "Morning", "Afternoon", "Evening"].includes(payload.preferred_contact_time)) {
        response.status(400).json({ success: false, message: "Select a valid preferred contact time." });
        return;
    }
    try {
        const captcha = await verifyTurnstileToken(payload.turnstile_token, request);
        if (!captcha.ok) {
            response.status(400).json({ success: false, message: "CAPTCHA verification failed. Please try again." });
            return;
        }
        const client = getSupabaseClient();
        const course = await resolvePublicCourse(client, payload.selected_course);
        if (!course) {
            response.status(400).json({ success: false, message: "Selected course is not available." });
            return;
        }
        const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
        const duplicate = await client
            .from("enquiries")
            .select("id, enquiry_number")
            .eq("phone", payload.mobile)
            .eq("course_name_snapshot", course.title)
            .in("source", ["apply_now", "public_course_enquiry"])
            .gte("created_at", since)
            .limit(1);
        if (duplicate.error) throw duplicate.error;
        if (duplicate.data && duplicate.data.length) {
            consumeVerifiedMobileToken(payload.mobile, payload.mobile_verification_token);
            response.json({
                success: true,
                message: "Your enquiry is already recorded.",
                enquiry_number: duplicate.data[0].enquiry_number,
                applicant_name: payload.student_name,
                course: course.title
            });
            return;
        }
        const enquiryNumber = await generateEnquiryNumber(client);
        const insertPayload = {
            enquiry_number: enquiryNumber,
            enquiry_type: "course_enquiry",
            source: "public_course_enquiry",
            name: payload.student_name,
            father_guardian_name: payload.guardian_name || null,
            phone: payload.mobile,
            address: payload.address || null,
            course_category: course.category || null,
            course_id: /^[0-9a-f-]{36}$/i.test(String(course.id || "")) ? course.id : null,
            course_name_snapshot: course.title,
            mobile_verified: true,
            preferred_contact_time: payload.preferred_contact_time || null,
            message: payload.message || null,
            status: "new",
            priority: "normal",
            consent_given: true,
            ip_address: formString((request.ip || request.get("x-forwarded-for") || "").split(",")[0], 80),
            user_agent: formString(request.get("user-agent") || "", 300)
        };
        if (!hasVerifiedMobileToken(payload.mobile, payload.mobile_verification_token)) {
            response.status(400).json({ success: false, message: "Please verify your mobile number before submitting." });
            return;
        }
        const result = await insertEnquiryWithFallback(client, insertPayload);
        if (result.error) throw result.error;
        consumeVerifiedMobileToken(payload.mobile, payload.mobile_verification_token);
        response.json({
            success: true,
            message: "Enquiry submitted successfully.",
            enquiry_number: result.data.enquiry_number,
            applicant_name: payload.student_name,
            course: course.title,
            contact: "+91-9950756514"
        });
    } catch (error) {
        sendApiError(response, 503, "Enquiry could not be submitted right now. Please call the academy.", error);
    }
});

app.post("/apply-now", function (request, response) {
    response.redirect(307, "/api/public/get-started");
});

app.get("/api/admin/enquiries", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const client = getSupabaseClient();
        const pageSettings = getPageSettings(request, { limit: 25, max: 100 });
        let query = client.from("enquiries").select(ENQUIRY_SELECT_COLUMNS, { count: "exact" });
        const search = formString(request.query.search, 120);
        if (search) {
            query = query.or(["name", "phone", "email", "enquiry_number", "course_name_snapshot"].map(function (column) {
                return column + ".ilike.%" + search.replace(/[%(),]/g, " ") + "%";
            }).join(","));
        }
        if (request.query.status) query = query.eq("status", formString(request.query.status, 40));
        if (request.query.source) query = query.eq("source", formString(request.query.source, 60));
        if (request.query.enquiry_type) query = query.eq("enquiry_type", formString(request.query.enquiry_type, 80));
        if (request.query.course) query = query.ilike("course_name_snapshot", "%" + formString(request.query.course, 120) + "%");
        if (request.query.date_from) query = query.gte("created_at", formString(request.query.date_from, 30));
        if (request.query.date_to) query = query.lte("created_at", formString(request.query.date_to, 30) + "T23:59:59");
        const sort = String(request.query.sort || "newest");
        if (sort === "oldest") query = query.order("created_at", { ascending: true });
        else if (sort === "name") query = query.order("name", { ascending: true });
        else if (sort === "status") query = query.order("status", { ascending: true });
        else if (sort === "course") query = query.order("course_name_snapshot", { ascending: true });
        else query = query.order("created_at", { ascending: false });
        const result = await query.range(pageSettings.from, pageSettings.to);
        if (result.error) throw result.error;
        sendPaged(response, result.data || [], result.count, pageSettings);
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not load enquiries.", error);
    }
});

app.get("/api/admin/enquiries/:id", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const id = formString(request.params.id, 80);
        if (!/^[0-9a-f-]{36}$/i.test(id)) {
            response.status(400).json({ success: false, message: "Invalid enquiry id." });
            return;
        }
        const result = await getSupabaseClient().from("enquiries").select(ENQUIRY_SELECT_COLUMNS).eq("id", id).single();
        if (result.error) throw result.error;
        response.json({ success: true, enquiry: result.data });
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not load enquiry.", error);
    }
});

app.patch("/api/admin/enquiries/:id", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const id = formString(request.params.id, 80);
        if (!/^[0-9a-f-]{36}$/i.test(id)) {
            response.status(400).json({ success: false, message: "Invalid enquiry id." });
            return;
        }
        const updates = { updated_at: new Date().toISOString() };
        if (request.body.status) {
            const status = formString(request.body.status, 40);
            if (!ENQUIRY_STATUSES.includes(status)) {
                response.status(400).json({ success: false, message: "Invalid enquiry status." });
                return;
            }
            updates.status = status;
            if (status === "contacted") updates.contacted_at = new Date().toISOString();
            if (status === "closed" || status === "converted" || status === "rejected") updates.closed_at = new Date().toISOString();
        }
        if (request.body.priority) updates.priority = formString(request.body.priority, 40);
        if (request.body.assigned_to !== undefined) updates.assigned_to = formString(request.body.assigned_to, 120) || null;
        if (request.body.admin_notes !== undefined) updates.admin_notes = formString(request.body.admin_notes, 2000) || null;
        if (request.body.follow_up_date !== undefined) updates.follow_up_date = formString(request.body.follow_up_date, 40) || null;
        const result = await getSupabaseClient().from("enquiries").update(updates).eq("id", id).select(ENQUIRY_SELECT_COLUMNS).single();
        if (result.error) throw result.error;
        response.json({ success: true, message: "Enquiry updated.", enquiry: result.data });
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not update enquiry.", error);
    }
});

app.post("/api/admin/enquiries/:id/accept", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const client = getSupabaseClient();
        const id = formString(request.params.id, 80);
        if (!/^[0-9a-f-]{36}$/i.test(id)) {
            response.status(400).json({ success: false, message: "Invalid application id." });
            return;
        }

        const enquiryResult = await client.from("enquiries").select(ENQUIRY_SELECT_COLUMNS).eq("id", id).single();
        if (enquiryResult.error) throw enquiryResult.error;
        const application = enquiryResult.data || {};
        if (String(application.enquiry_type || "").toLowerCase() !== "course_admission") {
            response.status(400).json({ success: false, message: "Only Get Started applications can be accepted." });
            return;
        }
        const currentStatus = String(application.status || "pending").toLowerCase();
        if (!["pending", "new"].includes(currentStatus)) {
            response.status(409).json({ success: false, message: "Application is already " + currentStatus + ".", application: application });
            return;
        }

        const requestedStudentId = formString(request.body.student_id, 80);
        const requestedExistingStudentId = formString(request.body.existing_student_id, 80);
        const courseValue = formString(request.body.course_id || request.body.course || application.course_id || application.course_name_snapshot, 160);
        const batchId = formString(request.body.batch_id, 120);
        const startDate = formString(request.body.start_date, 30) || new Date().toISOString().slice(0, 10);
        const endDate = formString(request.body.end_date, 30);
        const learningMode = formString(request.body.preferred_learning_mode || application.preferred_learning_mode, 60);
        const accountStatus = formString(request.body.account_status || "active", 40).toLowerCase();
        if (!["active", "blocked", "disabled", "inactive"].includes(accountStatus)) {
            response.status(400).json({ success: false, message: "Invalid student status." });
            return;
        }

        const course = await resolvePublicCourse(client, courseValue);
        if (!course) {
            response.status(400).json({ success: false, message: "Selected course is not available." });
            return;
        }
        const courseDbId = getCourseDbId(course);
        let selectedBatch = null;
        if (courseDbId) {
            const batches = await getPublicBatches(client, courseDbId);
            if (batchId) {
                selectedBatch = batches.find(function (batch) { return String(batch.id) === batchId; }) || null;
                if (!selectedBatch) {
                    response.status(400).json({ success: false, message: "Selected batch is not available for this course." });
                    return;
                }
            }
        }

        let student = requestedExistingStudentId ? await findStudentById(client, requestedExistingStudentId) : null;
        const matchedStudent = student || await findExistingStudentAccount(client, application.phone, application.email);
        if (matchedStudent && !requestedExistingStudentId) {
            response.status(409).json({
                success: false,
                message: "Existing student account found.",
                existing_student: {
                    id: matchedStudent.id,
                    name: matchedStudent.name,
                    mobile: matchedStudent.mobile,
                    email: matchedStudent.email,
                    course: matchedStudent.course,
                    course_id: matchedStudent.course_id
                },
                can_assign_existing: true
            });
            return;
        }
        if (!student && matchedStudent && requestedExistingStudentId) student = matchedStudent;

        const nowIso = new Date().toISOString();
        let createdStudent = false;
        let tempPassword = "";
        let studentId = student && student.id;
        let studentForAccess = student;
        if (!student) {
            studentId = requestedStudentId || await generateUniqueStudentId(client);
            const duplicateId = await findStudentById(client, studentId);
            if (duplicateId) {
                response.status(409).json({ success: false, message: "Student ID already exists. Regenerate and try again." });
                return;
            }
            tempPassword = formString(request.body.temporary_password, 80) || generateStrongTemporaryPassword();
            const studentPayload = {
                id: studentId,
                password: hashPassword(tempPassword),
                name: application.name,
                student_name: application.name,
                father_name: application.father_guardian_name || null,
                mobile: normalizePhone(application.phone),
                alternate_mobile: normalizePhone(application.alternate_phone) || null,
                email: application.email || null,
                address: [application.address, application.city, application.state, application.pin_code].filter(Boolean).join(", "),
                course: course.title,
                course_id: courseDbId,
                batch_id: selectedBatch ? selectedBatch.id : null,
                batch: selectedBatch ? selectedBatch.batch_name : "",
                admission_date: startDate,
                course_duration: course.duration || endDate || "",
                account_status: accountStatus,
                must_change_password: true,
                created_from_application_id: id,
                fees_status: "paid",
                due_date: null,
                payment_note: [
                    "Created from accepted Get Started application.",
                    learningMode ? "Learning mode: " + learningMode + "." : "",
                    endDate ? "Course end date: " + endDate + "." : ""
                ].filter(Boolean).join(" ")
            };
            const studentInsert = await insertStudentWithFallback(client, studentPayload);
            if (studentInsert.error) throw studentInsert.error;
            createdStudent = true;
            studentForAccess = Object.assign({}, studentPayload, studentInsert.data || {});
        } else {
            studentId = student.id;
            const updatePayload = {
                course: course.title,
                course_id: courseDbId,
                batch_id: selectedBatch ? selectedBatch.id : (batchId || student.batch_id || null),
                batch: selectedBatch ? selectedBatch.batch_name : (student.batch || ""),
                account_status: accountStatus,
                admission_date: student.admission_date || startDate,
                course_duration: course.duration || student.course_duration || "",
                payment_note: [
                    student.payment_note || "",
                    "Course assigned from accepted Get Started application.",
                    learningMode ? "Learning mode: " + learningMode + "." : "",
                    endDate ? "Course end date: " + endDate + "." : ""
                ].filter(Boolean).join(" ")
            };
            const studentUpdate = await client.from("students").update(updatePayload).eq("id", studentId).select(STUDENT_ADMIN_COLUMNS).single();
            if (studentUpdate.error) throw studentUpdate.error;
            studentForAccess = studentUpdate.data || Object.assign({}, student, updatePayload);
        }

        if (!studentHasCourseAccess(studentForAccess, course)) {
            if (createdStudent) await client.from("students").delete().eq("id", studentId);
            response.status(500).json({ success: false, message: "Student was created but course access could not be verified." });
            return;
        }

        const updatePayload = {
            status: "approved",
            approved_by: admin.username || admin.full_name || "admin",
            approved_at: nowIso,
            accepted_by: admin.username || admin.full_name || "admin",
            accepted_at: nowIso,
            student_id: studentId,
            credentials_status: createdStudent ? "credentials_prepared" : "existing_student_assigned",
            course_id: courseDbId,
            course_name_snapshot: course.title,
            preferred_learning_mode: learningMode || null,
            course_end_date: endDate || null,
            updated_at: nowIso,
            admin_notes: formString(request.body.admin_notes || application.admin_notes, 2000) || application.admin_notes || null
        };
        let updateResult = null;
        const approvedBy = admin.username || admin.full_name || "admin";
        const approvalRpc = await client.rpc("approve_existing_student_application", {
            p_admin_username: approvedBy,
            p_application_id: id,
            p_end_date: endDate || null,
            p_start_date: startDate || null,
            p_student_id: studentId
        });
        if (approvalRpc.error && approvalRpc.error.code !== "PGRST202") {
            if (createdStudent) await client.from("students").delete().eq("id", studentId);
            throw approvalRpc.error;
        }
        if (approvalRpc.error) {
            if (courseDbId) {
                const enrollmentPayload = {
                    student_id: studentId,
                    course_id: courseDbId,
                    source_application_id: id,
                    status: "active",
                    start_date: startDate || null,
                    end_date: endDate || null,
                    enrolled_by: approvedBy,
                    updated_at: nowIso
                };
                const enrollmentResult = await client
                    .from("course_enrollments")
                    .upsert(enrollmentPayload, { onConflict: "student_id,course_id" })
                    .select("id")
                    .limit(1);
                if (enrollmentResult.error && !["42P01", "PGRST205", "PGRST204"].includes(enrollmentResult.error.code)) {
                    if (createdStudent) await client.from("students").delete().eq("id", studentId);
                    throw enrollmentResult.error;
                }
            }
            updateResult = await updateEnquiryWithFallback(client, id, updatePayload);
            if (updateResult.error) {
                if (createdStudent) await client.from("students").delete().eq("id", studentId);
                throw updateResult.error;
            }
        } else {
            const refreshedApplication = await client.from("enquiries").select(ENQUIRY_SELECT_COLUMNS).eq("id", id).single();
            updateResult = refreshedApplication.error ? { data: application } : refreshedApplication;
        }

        const credentialMessage = createdStudent ? buildCredentialMessage(application.name, studentId, tempPassword, course.title) : "";
        response.json({
            success: true,
            message: "Student approved successfully.",
            application: updateResult.data,
            student: {
                id: studentId,
                name: application.name,
                mobile: normalizePhone(application.phone),
                course: course.title,
                created: createdStudent,
                course_access_status: "active"
            },
            temporary_password: createdStudent ? tempPassword : "",
            credential_message: credentialMessage,
            whatsapp_url: credentialMessage ? "https://wa.me/" + normalizeWhatsAppNumber(application.phone) + "?text=" + encodeURIComponent(credentialMessage) : ""
        });
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not accept application.", error);
    }
});

app.post("/api/admin/enquiries/:id/reject", async function (request, response) {
    try {
        const admin = await requireAdmin(request, response);
        if (!admin) return;
        const id = formString(request.params.id, 80);
        const reason = formString(request.body.rejection_reason || request.body.reason, 600);
        if (!/^[0-9a-f-]{36}$/i.test(id)) {
            response.status(400).json({ success: false, message: "Invalid application id." });
            return;
        }
        if (!reason) {
            response.status(400).json({ success: false, message: "Rejection reason is required." });
            return;
        }
        const client = getSupabaseClient();
        const enquiryResult = await client.from("enquiries").select(ENQUIRY_SELECT_COLUMNS).eq("id", id).single();
        if (enquiryResult.error) throw enquiryResult.error;
        const application = enquiryResult.data || {};
        if (String(application.enquiry_type || "").toLowerCase() !== "course_admission") {
            response.status(400).json({ success: false, message: "Only Get Started applications can be rejected." });
            return;
        }
        const currentStatus = String(application.status || "pending").toLowerCase();
        if (!["pending", "new"].includes(currentStatus)) {
            response.status(409).json({ success: false, message: "Application is already " + currentStatus + "." });
            return;
        }
        const nowIso = new Date().toISOString();
        const updateResult = await updateEnquiryWithFallback(client, id, {
            status: "rejected",
            rejected_by: admin.username || admin.full_name || "admin",
            rejected_at: nowIso,
            rejection_reason: reason,
            updated_at: nowIso
        });
        if (updateResult.error) throw updateResult.error;
        const rejectionMessage = buildRejectionMessage(application.name, application.course_name_snapshot, reason);
        response.json({
            success: true,
            message: "Application rejected.",
            application: updateResult.data,
            rejection_message: rejectionMessage,
            whatsapp_url: "https://wa.me/" + normalizeWhatsAppNumber(application.phone) + "?text=" + encodeURIComponent(rejectionMessage)
        });
    } catch (error) {
        sendApiError(response, 500, error.message || "Could not reject application.", error);
    }
});

app.get("/admin/login", function (request, response) {
    response.sendFile(path.join(__dirname, "login.html"));
});

app.get("/health", function (request, response) {
    response.setHeader("Cache-Control", "no-store");
    response.json({ status: "ok" });
});

function isSensitiveStaticRequest(requestPath) {
    let normalized = "/";
    try {
        normalized = path.posix.normalize(decodeURIComponent(String(requestPath || "/")).replace(/\\/g, "/"));
    } catch (error) {
        return true;
    }
    if (normalized.includes("..")) return true;
    const parts = normalized.split("/").filter(Boolean);
    if (!parts.length) return false;
    const first = String(parts[0] || "").toLowerCase();
    const base = String(parts[parts.length - 1] || "").toLowerCase();
    const extension = path.extname(base).toLowerCase();
    if (first === ".git" || first === "node_modules" || first === "api" || first === "scripts" || first.startsWith("tmp-")) return true;
    if (["server.js", "package.json", "package-lock.json", ".env", ".env.example", ".gitignore"].includes(base)) return true;
    if ([".sql", ".md", ".log", ".bak", ".backup", ".zip", ".gz", ".7z", ".rar"].includes(extension)) return true;
    return false;
}

app.use(function blockSensitiveStaticFiles(request, response, next) {
    if (!isSensitiveStaticRequest(request.path)) {
        next();
        return;
    }
    response.status(404);
    if (request.path.indexOf("/api/") === 0 || request.accepts("json")) {
        response.json({ success: false, message: "Route not found." });
        return;
    }
    response.type("text").send("Not found");
});

app.use(express.static(__dirname, {
    etag: true,
    maxAge: "7d",
    setHeaders: function (response, filePath) {
        if (/\.(html)$/i.test(filePath)) {
            const privateHtml = /(?:admin|dashboard|studymaterial|profile|assignments|attendance|emi|pdf-viewer|login)\.html$/i.test(filePath);
            response.setHeader("Cache-Control", privateHtml ? "no-store" : "no-cache");
            return;
        }
        if (/\.(js|css|png|jpg|jpeg|webp|gif|svg|ico|woff2?)$/i.test(filePath)) {
            response.setHeader("Cache-Control", "public, max-age=604800, immutable");
        }
    }
}));

app.use(function (request, response) {
    response.status(404).json({
        success: false,
        message: "Route not found."
    });
});

app.use(function globalErrorHandler(error, request, response, next) {
    if (response.headersSent) {
        next(error);
        return;
    }
    sendApiError(response, error.statusCode || error.status || 500, "Request could not be completed. Please try again or contact support.", error, {
        method: request.method,
        path: request.path
    });
});

async function start() {
    validateSecurityEnvironment();
    console.log("Verifying Cloudflare R2 credentials...");
    const r2 = await testConnection();
    console.log("Cloudflare R2 verified", {
        bucket: r2.bucket,
        endpoint: r2.endpoint,
        totalFiles: r2.totalFiles,
        responseTimeMs: r2.responseTimeMs
    });

    const supabase = getSupabaseConfig();
    console.log("Supabase configured", {
        url: supabase.url,
        keyLoaded: Boolean(supabase.key),
        serverKeyRole: getSupabaseJwtRole(supabase.key) || (String(supabase.key || "").indexOf("sb_secret_") === 0 ? "secret" : "publishable"),
        serviceRoleCapable: isSupabaseServiceRoleKey(supabase.key)
    });
    if (!isSupabaseServiceRoleKey(supabase.key)) {
        console.warn("Supabase server key is not service_role capable. Protected backend writes may be blocked by RLS.");
    }

    const server = app.listen(PORT, function () {
        console.log("Server started");
        console.log("Local URL: http://localhost:" + PORT);
    });
    function shutdown(signal) {
        console.log(signal + " received. Closing HTTP server...");
        server.close(function (error) {
            if (error) {
                console.error("HTTP server close failed", serializeR2Error(error));
                process.exit(1);
                return;
            }
            console.log("HTTP server closed.");
            process.exit(0);
        });
        setTimeout(function () {
            console.error("Forced shutdown after timeout.");
            process.exit(1);
        }, 10000).unref();
    }
    process.once("SIGTERM", function () { shutdown("SIGTERM"); });
    process.once("SIGINT", function () { shutdown("SIGINT"); });
}

start().catch(function (error) {
    console.error("Server startup failed");
    sendStartupError(error);
    process.exit(1);
});

process.on("unhandledRejection", function (error) {
    console.error("Unhandled promise rejection", serializeR2Error(error));
});

process.on("uncaughtException", function (error) {
    console.error("Uncaught exception", serializeR2Error(error));
    process.exit(1);
});

function sendStartupError(error) {
    const details = serializeR2Error(error);
    console.error({
        name: details.name,
        message: details.message,
        code: details.code,
        status: details.status,
        stack: details.stack,
        metadata: details.metadata
    });
}

