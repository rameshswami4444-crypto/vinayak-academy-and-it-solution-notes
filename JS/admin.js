(function () {
    console.info("[EnquiryBuilder] admin.js loaded", "enquiry-builder-debug-20261115-2");
    if (window.__vinayakAdminLoaded) return;
    window.__vinayakAdminLoaded = true;
    window.__vinayakAdminLoadedAt = new Date().toISOString();
    const COURSES = ["ECCE", "ADFA", "DCFA", "EXCEL", "RS-CIT", "CCC"];
    let studentsCache = [];
    let feesCache = [];
    let emisCache = [];
    let paymentsCache = [];
    let coursesCache = [];
    let batchesCache = [];
    let notesCache = [];
    let materialCoursesCache = [];
    let announcementsCache = [];
    let enquiriesCache = [];
    let approvedStudentsCache = [];
    let attendanceReportCache = null;
    let dashboardStatsCache = null;
    let globalStatsCache = null;
    let activeBatchDetailsId = "";
    let activeAttendanceSessionId = "";
    let attendancePollTimer = null;
    let attendanceRealtimeChannel = null;
    let attendanceRealtimeActive = false;
    const serverPageState = {};
    const loadedAdminTables = {};
    let materialUploadQueue = [];
    let materialUploadCancelled = false;
    const activeMaterialUploads = {};
    let bulkRows = [];
    let emiMode = "auto";
    let addEditEmiInFlight = false;
    let editStudentContextId = "";
    let currentAdmissionStep = 1;
    let approvalContext = null;
    let enquiryFormState = { title: "", description: "", is_active: true, all_courses: true, course_ids: [], fields: [] };
    let enquiryDraggedIndex = null;
    const DEFAULT_ENQUIRY_FIELDS = [
        { key: "name", label: "Name", type: "text", required: true, visible: true, options: [] },
        { key: "phone", label: "Mobile Number", type: "tel", required: true, visible: true, options: [] },
        { key: "email", label: "Email", type: "email", required: false, visible: true, options: [] },
        { key: "subject", label: "Subject", type: "text", required: true, visible: true, options: [] },
        { key: "enquiry_type_option", label: "Enquiry Type", type: "select", required: true, visible: true, options: ["Course Information", "Fees", "Admission", "Other"] },
        { key: "message", label: "Message", type: "textarea", required: true, visible: true, options: [] }
    ];
    const paginationState = { students: 1, emi: 1, bulk: 1, material: 1, announcements: 1, enquiries: 1, approvedStudents: 1, payments: 1, reports: 1, attendanceReport: 1 };
    const PAGE_SIZES = { students: 8, emi: 8, bulk: 10, material: 10, announcements: 10, enquiries: 25, approvedStudents: 25, payments: 25, reports: 25, attendanceReport: 50 };
    const TABLE_COLUMNS = {
        student_fees: "id, student_id, total_fee, admission_fee, remaining_fee, total_emis, status, paid_amount, institute_id",
        emis: "id, student_id, emi_number, amount, due_date, paid_date, status, payment_id, institute_id",
        payments: "id, student_id, emi_id, amount, payment_mode, transaction_id, payment_date, remark, institute_id",
        announcements: "id, title, message, target_course, created_at, institute_id, all_courses, content, expires_at, is_pinned, target_courses",
        batches: "id, course_id, batch_name, timing, status",
        courses: "id, course_name, duration, total_fee, description, created_at, institute_id"
    };
    const MAX_PDF_SIZE = 200 * 1024 * 1024;
    const DB = {
        batches: {
            table: "batches",
            id: "id",
            courseId: "course_id",
            name: "batch_name",
            timing: "timing",
            status: "status"
        },
        students: {
            batchId: "batch_id",
            batchText: "batch",
            courseId: "course_id",
            courseText: "course"
        }
    };
    const BULK_COLUMNS = [
        "Student ID", "Password", "Student Name", "Father Name", "Mobile", "Alternate Mobile", "Email", "Address", "Course", "Batch", "Admission Date", "Course Duration", "Total Fee", "Advance Fee", "Remaining Fee", "Number of EMI", "First EMI Due Date"
    ];

    function getIdentifier(student) {
        return student[window.VinayakAuth.getStudentIdentifierColumn()] || student.id || "";
    }

    function escapeHtml(value) {
        return String(value || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    function getValue(id) {
        const field = document.getElementById(id);
        return field ? field.value.trim() : "";
    }

    function setValue(id, value) {
        const field = document.getElementById(id);
        if (field) {
            field.value = value == null ? "" : value;
        }
    }

    async function loadEnquiryFormConfig() {
        console.info("[EnquiryBuilder] settings fetch called", "/api/admin/enquiry-form-config");
        var response = await apiFetch("/api/admin/enquiry-form-config", { headers: { "Accept": "application/json" } });
        console.info("[EnquiryBuilder] settings response", response.status);
        var payload = await response.json().catch(function () { return null; });
        console.info("[EnquiryBuilder] settings JSON", payload && Object.keys(payload));
        if (!response.ok || !payload || payload.success === false) throw new Error((payload && payload.message) || "Could not load form settings.");
        enquiryFormState = Object.assign(enquiryFormState, payload.config || {});
        if (typeof enquiryFormState.fields === "string") {
            try { enquiryFormState.fields = JSON.parse(enquiryFormState.fields); } catch (error) { enquiryFormState.fields = []; setPanelMessage("Saved enquiry fields JSON is invalid. Default fields are shown; save only after reviewing them.", "error"); }
        }
        enquiryFormState.fields = Array.isArray(enquiryFormState.fields) && enquiryFormState.fields.length ? enquiryFormState.fields : DEFAULT_ENQUIRY_FIELDS.map(function (field) { return Object.assign({}, field, { options: (field.options || []).slice() }); });
        enquiryFormState.fields.forEach(function (field) { if (field.visible === undefined) field.visible = true; });
        console.info("[EnquiryBuilder] settings fields parsed", enquiryFormState.fields.length);
        renderEnquiryBuilder();
        console.info("[EnquiryBuilder] fields rendering completed");
    }

    async function saveEnquiryFormConfig(event) {
        event.preventDefault();
        try {
            syncEnquiryFormState();
            var response = await apiFetch("/api/admin/enquiry-form-config", { method: "PATCH", headers: { "Content-Type": "application/json", "Accept": "application/json" }, body: JSON.stringify(enquiryFormState) });
            var payload = await response.json(); if (!response.ok || payload.success === false) throw new Error(payload.message || "Could not save form settings.");
            enquiryFormState = Object.assign(enquiryFormState, payload.config || {}); renderEnquiryBuilder();
            setPanelMessage(payload.message || "Enquiry form settings saved.", "success");
        } catch (error) { setPanelMessage(error.message || "Invalid form settings.", "error"); }
    }

    function syncEnquiryFormState() {
        enquiryFormState.title = getValue("enquiryConfigTitle");
        enquiryFormState.description = getValue("enquiryConfigDescription");
        enquiryFormState.is_active = Boolean(document.getElementById("enquiryConfigActive") && document.getElementById("enquiryConfigActive").checked);
        // Course targeting was removed from this builder; the public enquiry form uses all active courses.
        enquiryFormState.all_courses = true;
        enquiryFormState.course_ids = [];
    }

    function renderEnquiryCourses() {
        var target = document.getElementById("enquiryCourseChecklist"); if (!target) return;
        var selected = (enquiryFormState.course_ids || []).map(String), options = getCourseOptions();
        console.info("[EnquiryBuilder] course mapping", { received: coursesCache.length, mapped: options.length });
        target.innerHTML = options.length ? options.map(function (course) { return '<label class="enquiry-course-option"><input type="checkbox" name="enquiryCourseIds" value="' + escapeHtml(course.id) + '"' + (selected.includes(course.id) ? ' checked' : '') + '><span><strong>' + escapeHtml(course.name) + '</strong><small>Active</small></span></label>'; }).join("") : '<p class="admin-note">No courses found in the existing courses table.</p>';
        var all = document.getElementById("enquiryConfigAllCourses"); target.classList.toggle("is-disabled", Boolean(all && all.checked)); target.querySelectorAll("input").forEach(function (input) { input.disabled = Boolean(all && all.checked); });
        updateEnquiryCourseCount();
    }

    function updateEnquiryCourseCount() { var count = document.querySelectorAll('[name="enquiryCourseIds"]:checked').length, el = document.getElementById("enquiryCourseCount"); if (el) el.textContent = count + " Courses Selected"; }

    function renderEnquiryFields() {
        var target = document.getElementById("enquiryFieldsBuilder"); if (!target) return;
        var fields = enquiryFormState.fields || [];
        target.innerHTML = fields.length ? fields.map(function (field, index) { return '<div class="enquiry-field-row" draggable="true" data-enquiry-field-index="' + index + '"><span class="drag-handle">⁙</span><strong>' + escapeHtml(field.label) + '</strong><span>' + escapeHtml(field.key) + '</span><select data-enquiry-type="' + index + '"><option value="text">Text</option><option value="email">Email</option><option value="tel">Phone</option><option value="number">Number</option><option value="textarea">Textarea</option><option value="select">Dropdown</option><option value="checkbox">Checkbox</option><option value="radio">Radio</option><option value="date">Date</option></select><button type="button" class="enquiry-mini-toggle ' + (field.required ? 'on' : '') + '" data-enquiry-required="' + index + '" aria-label="Toggle required"></button><button type="button" class="enquiry-mini-toggle ' + (field.visible !== false ? 'on' : '') + '" data-enquiry-visible="' + index + '" aria-label="Toggle visibility"></button><span class="enquiry-row-actions"><button type="button" data-enquiry-edit="' + index + '">✎</button><button type="button" data-enquiry-delete="' + index + '">♲</button></span></div>'; }).join("") : '<p class="admin-note">No fields configured. Add a field to start building the form.</p>';
        target.querySelectorAll("[data-enquiry-type]").forEach(function (select) { select.value = fields[Number(select.dataset.enquiryType)].type || "text"; });
        renderEnquiryPreview();
    }

    function renderEnquiryPreview() { var target = document.getElementById("enquiryLivePreview"); if (!target) return; var fields = (enquiryFormState.fields || []).filter(function (field) { return field.visible !== false; }); target.innerHTML = '<div class="enquiry-preview-form"><h2>' + escapeHtml(enquiryFormState.title || "General Enquiry") + '</h2><p>' + escapeHtml(enquiryFormState.description || "") + '</p>' + fields.map(function (field) { var c = field.type === "textarea" ? '<textarea></textarea>' : field.type === "select" || field.type === "radio" ? '<select><option>Select</option></select>' : field.type === "checkbox" ? '<input type="checkbox">' : '<input type="' + escapeHtml(field.type || "text") + '">'; return '<div class="preview-field"><label>' + escapeHtml(field.label) + (field.required ? ' *' : '') + '</label>' + c + '</div>'; }).join("") + '<label><input type="checkbox"> I agree to be contacted regarding my enquiry.</label><button class="enquiry-preview-submit" type="button">Submit Enquiry</button></div>'; }

    function renderEnquiryBuilder() { setValue("enquiryConfigTitle", enquiryFormState.title || "General Enquiry"); setValue("enquiryConfigDescription", enquiryFormState.description || ""); var active = document.getElementById("enquiryConfigActive"); if (active) active.checked = enquiryFormState.is_active !== false; var all = document.getElementById("enquiryConfigAllCourses"); if (all) all.checked = enquiryFormState.all_courses !== false; var label = document.getElementById("enquiryConfigActiveLabel"); if (label) label.textContent = active && active.checked ? "Active" : "Inactive"; renderEnquiryCourses(); renderEnquiryFields(); }

    function openEnquiryFieldModal(index) { var field = index === "" || index == null ? { key: "", label: "", type: "text", required: false, visible: true, options: [] } : enquiryFormState.fields[Number(index)]; setValue("enquiryFieldIndex", index == null ? "" : index); setValue("enquiryFieldLabel", field.label); setValue("enquiryFieldKey", field.key); setValue("enquiryFieldType", field.type || "text"); setValue("enquiryFieldOptions", (field.options || []).join("\n")); var req = document.getElementById("enquiryFieldRequired"), vis = document.getElementById("enquiryFieldVisible"); if (req) req.checked = Boolean(field.required); if (vis) vis.checked = field.visible !== false; updateEnquiryOptionsVisibility(); document.getElementById("enquiryFieldModal").hidden = false; }
    function updateEnquiryOptionsVisibility() { var type = getValue("enquiryFieldType"), group = document.getElementById("enquiryOptionsGroup"); if (group) group.hidden = !["select", "radio"].includes(type); }
    function saveEnquiryField(event) { event.preventDefault(); var key = getValue("enquiryFieldKey").toLowerCase(); if (!/^[a-z][a-z0-9_]*$/.test(key)) { setPanelMessage("Field key must start with a letter and contain only letters, numbers or underscores.", "error"); return; } var index = getValue("enquiryFieldIndex"), duplicate = enquiryFormState.fields.some(function (field, i) { return field.key === key && String(i) !== String(index); }); if (duplicate) { setPanelMessage("Field keys must be unique.", "error"); return; } var field = { key: key, label: getValue("enquiryFieldLabel"), type: getValue("enquiryFieldType"), required: Boolean(document.getElementById("enquiryFieldRequired").checked), visible: Boolean(document.getElementById("enquiryFieldVisible").checked), options: getValue("enquiryFieldOptions").split("\n").map(function (x) { return x.trim(); }).filter(Boolean) }; if (index === "") enquiryFormState.fields.push(field); else enquiryFormState.fields[Number(index)] = field; document.getElementById("enquiryFieldModal").hidden = true; renderEnquiryFields(); }

    function setText(id, value) {
        const element = document.getElementById(id);
        if (element) {
            element.textContent = String(value);
        }
    }

    function toNumber(value) {
        const number = Number(value);
        return Number.isFinite(number) ? number : 0;
    }

    function normalizeKey(value) {
        return String(value || "").trim().toLowerCase();
    }

    function money(value) {
        return "Rs. " + toNumber(value).toFixed(2);
    }

    function getApiBase() {
        const configured = String(window.API_BASE_URL || window.VINAYAK_API_BASE || "").replace(/\/+$/, "");
        return window.VinayakApi ? window.VinayakApi.baseUrl : (configured || (window.location && window.location.origin) || "");
    }

    function apiUrl(path) {
        return window.VinayakApi ? window.VinayakApi.url(path) : getApiBase() + path;
    }

    function apiFetch(path, options) {
        const nextOptions = Object.assign({}, options || {});
        const headers = Object.assign({}, nextOptions.headers || {});
        applyAdminAuthHeaders(headers);
        nextOptions.headers = headers;
        return window.VinayakApi ? window.VinayakApi.fetch(path, nextOptions) : fetch(apiUrl(path), nextOptions);
    }

    function applyAdminAuthHeaders(headers) {
        try {
            const session = JSON.parse(window.localStorage.getItem("admin_session") || "{}");
            if (session && session.role === "admin") {
                headers["X-Admin-Id"] = session.adminId || "";
                headers["X-Admin-Token"] = session.adminToken || "";
            }
        } catch (error) {
            console.warn("Admin auth headers unavailable", error);
        }
        return headers;
    }

    async function hashPasswordForStorage(password) {
        const value = String(password || "");
        if (!value) return "";
        if (value.indexOf("scrypt$") === 0) return value;
        const response = await apiFetch("/api/admin/password/hash", {
            method: "POST",
            headers: { "Content-Type": "application/json", "Accept": "application/json" },
            body: JSON.stringify({ password: value })
        });
        const payload = await response.json().catch(function () { return {}; });
        if (!response.ok || payload.success === false || !payload.password_hash) {
            throw new Error(payload.message || "Could not prepare password securely.");
        }
        return payload.password_hash;
    }

    function getCourseId(course) {
        return String((course && course.id) || "");
    }

    function getCourseName(course) {
        return String((course && (course.course_name || course.name || course.title || course.course || course.code)) || "");
    }

    function getCourseLabelById(courseId) {
        const match = coursesCache.find(function (course) {
            return getCourseId(course) === String(courseId || "");
        });
        return match ? getCourseName(match) : String(courseId || "-");
    }

    function getNoteCourseIds(note) {
        const noteId = String((note && note.id) || "");
        const mapped = materialCoursesCache
            .filter(function (row) { return String(row.note_id || "") === noteId; })
            .map(function (row) { return String(row.course_id || ""); })
            .filter(Boolean);
        if (mapped.length) {
            return Array.from(new Set(mapped));
        }
        return note && note.course_id ? [String(note.course_id)] : [];
    }

    function getNoteCourseLabels(note) {
        const labels = getNoteCourseIds(note).map(getCourseLabelById).filter(Boolean);
        return labels.length ? labels.join(", ") : "-";
    }

    function setSelectOptions(selectId, options, placeholder, emptyText) {
        const select = document.getElementById(selectId);
        if (!select) return;
        const current = select.value;
        if (!options.length) {
            select.innerHTML = '<option value="">' + escapeHtml(emptyText || "No courses available") + '</option>';
            select.value = "";
            return;
        }
        select.innerHTML = '<option value="">' + escapeHtml(placeholder || "Select course") + '</option>' + options.map(function (option) {
            return '<option value="' + escapeHtml(option.value) + '">' + escapeHtml(option.label) + '</option>';
        }).join("");
        select.value = options.some(function (option) { return option.value === current; }) ? current : "";
    }

    function setFilterOptions(selectId, options, allText) {
        const select = document.getElementById(selectId);
        if (!select) return;
        const current = select.value;
        select.innerHTML = '<option value="">' + escapeHtml(allText || "All") + '</option>' + options.map(function (option) {
            return '<option value="' + escapeHtml(option.value) + '">' + escapeHtml(option.label) + '</option>';
        }).join("");
        select.value = options.some(function (option) { return option.value === current; }) ? current : "";
    }

    function getCourseOptions() {
        return coursesCache
            .map(function (course) {
                return { id: getCourseId(course), name: getCourseName(course) };
            })
            .filter(function (course) { return course.id && course.name; })
            .sort(function (a, b) { return a.name.localeCompare(b.name); });
    }

    function getCourseIdByName(courseName) {
        const normalized = normalizeKey(courseName);
        const match = coursesCache.find(function (course) {
            return normalizeKey(getCourseName(course)) === normalized;
        });
        return match ? getCourseId(match) : "";
    }

    function getBatchId(batch) {
        return String((batch && batch.id) || "");
    }

    function getBatchName(batch) {
        return String((batch && (batch[DB.batches.name] || batch.name || batch.batch)) || "");
    }

    function getBatchStatus(batch) {
        return String((batch && batch[DB.batches.status]) || "Active").trim() === "Inactive" ? "Inactive" : "Active";
    }

    function getBatchTiming(batch) {
        return String((batch && batch[DB.batches.timing]) || "");
    }

    function splitBatchTiming(batch) {
        const parts = getBatchTiming(batch).split(" - ");
        return { start: parts[0] || "", end: parts[1] || "" };
    }

    function getBatchById(batchId) {
        return batchesCache.find(function (batch) {
            return getBatchId(batch) === String(batchId || "");
        });
    }

    function getBatchLabelById(batchId) {
        const batch = getBatchById(batchId);
        return batch ? getBatchName(batch) : String(batchId || "");
    }

    function getStudentBatchId(student) {
        return String((student && student[DB.students.batchId]) || "");
    }

    function getStudentBatchName(student) {
        return getBatchLabelById(getStudentBatchId(student)) || String((student && student[DB.students.batchText]) || "");
    }

    function getStudentCourseId(student) {
        return String((student && student[DB.students.courseId]) || "") || getCourseIdByName(student && student[DB.students.courseText]);
    }

    function getBatchOptionsForCourse(courseId, activeOnly) {
        return batchesCache
            .filter(function (batch) {
                return (!courseId || String(batch[DB.batches.courseId] || "") === String(courseId))
                    && (!activeOnly || getBatchStatus(batch) === "Active");
            })
            .map(function (batch) {
                return { value: getBatchId(batch), label: getBatchName(batch) };
            })
            .filter(function (batch) { return batch.value && batch.label; })
            .sort(function (a, b) { return a.label.localeCompare(b.label); });
    }

    function setBatchSelectOptions(selectId, courseId, placeholder, includeAll, selectedValue, activeOnly) {
        const options = getBatchOptionsForCourse(courseId, activeOnly !== false);
        if (includeAll) {
            setFilterOptions(selectId, options, placeholder || "All Batches");
        } else {
            setSelectOptions(selectId, options, placeholder || "Select batch", courseId ? "No batches found" : "Select course first");
        }
        if (selectedValue != null) {
            const select = document.getElementById(selectId);
            if (select) select.value = String(selectedValue || "");
        }
    }

    function getSelectedCourseIdFromStudentSelect(selectId) {
        const value = getValue(selectId);
        return getCourseIdByName(value) || value;
    }

    function getSelectedAdditionalCourseIds(selectId) {
        const picker = document.getElementById(selectId);
        return picker ? Array.from(picker.querySelectorAll('[data-course-picker-option]:checked')).map(function (input) { return String(input.value || ""); }).filter(Boolean) : [];
    }

    function setAdditionalCourseOptions(selectId, selectedIds, primaryId) {
        const picker = document.getElementById(selectId);
        if (!picker) return;
        const selected = new Set((selectedIds || []).map(String));
        picker.dataset.primaryCourseId = String(primaryId || "");
        const options = getCourseOptions().filter(function (course) { return String(course.id) !== String(primaryId || ""); });
        const optionsTarget = picker.querySelector(".course-picker-options");
        if (!optionsTarget) return;
        optionsTarget.innerHTML = options.length ? options.map(function (course) {
            const id = String(course.id);
            return '<label class="course-picker-option"><input type="checkbox" data-course-picker-option value="' + escapeHtml(id) + '"' + (selected.has(id) ? ' checked' : '') + '><span>' + escapeHtml(course.name) + '</span></label>';
        }).join("") : '<span class="course-picker-empty">No additional courses available</span>';
        renderAdditionalCoursePicker(selectId);
    }

    function renderAdditionalCoursePicker(selectId) {
        const picker = document.getElementById(selectId);
        if (!picker) return;
        const selected = Array.from(picker.querySelectorAll('[data-course-picker-option]:checked'));
        const chips = picker.querySelector(".course-picker-chips");
        const placeholder = picker.querySelector(".course-picker-placeholder");
        const options = getCourseOptions();
        if (placeholder) placeholder.textContent = selected.length ? selected.length + " course" + (selected.length === 1 ? "" : "s") + " selected" : "Select additional courses";
        if (chips) chips.innerHTML = selected.map(function (input) {
            const course = options.find(function (item) { return String(item.id) === String(input.value); });
            return '<span class="course-picker-chip">' + escapeHtml(course ? course.name : input.value) + '<button type="button" data-remove-course-picker="' + escapeHtml(input.value) + '" aria-label="Remove course">&times;</button></span>';
        }).join("");
        const all = picker.querySelector("[data-course-picker-select-all]");
        if (all) all.checked = selected.length > 0 && selected.length === picker.querySelectorAll('[data-course-picker-option]').length;
    }

    function bindCoursePickers() {
        document.querySelectorAll("[data-course-picker]").forEach(function (picker) {
            if (picker.dataset.pickerBound) return;
            picker.dataset.pickerBound = "true";
            const toggle = picker.querySelector(".course-picker-toggle");
            const menu = picker.querySelector(".course-picker-menu");
            const search = picker.querySelector(".course-picker-search");
            toggle.addEventListener("click", function () {
                const open = menu.hidden;
                document.querySelectorAll(".course-picker-menu").forEach(function (item) { item.hidden = true; });
                document.querySelectorAll(".course-picker-toggle").forEach(function (item) { item.setAttribute("aria-expanded", "false"); });
                menu.hidden = !open;
                toggle.setAttribute("aria-expanded", String(open));
                if (open && search) search.focus();
            });
            picker.addEventListener("change", function (event) {
                if (event.target.matches("[data-course-picker-select-all]")) {
                    picker.querySelectorAll('[data-course-picker-option]').forEach(function (input) { input.checked = event.target.checked; });
                }
                renderAdditionalCoursePicker(picker.id);
            });
            picker.addEventListener("click", function (event) {
                const remove = event.target.closest("[data-remove-course-picker]");
                if (!remove) return;
                const input = picker.querySelector('[data-course-picker-option][value="' + CSS.escape(remove.dataset.removeCoursePicker) + '"]');
                if (input) input.checked = false;
                renderAdditionalCoursePicker(picker.id);
            });
            if (search) search.addEventListener("input", function () {
                const query = search.value.trim().toLowerCase();
                picker.querySelectorAll(".course-picker-option").forEach(function (option) { option.hidden = query && !option.textContent.toLowerCase().includes(query); });
            });
        });
        document.addEventListener("click", function (event) {
            if (event.target.closest("[data-course-picker]")) return;
            document.querySelectorAll(".course-picker-menu").forEach(function (menu) { menu.hidden = true; });
            document.querySelectorAll(".course-picker-toggle").forEach(function (toggle) { toggle.setAttribute("aria-expanded", "false"); });
        });
    }

    async function getStudentEnrollmentIds(studentId) {
        const result = await window.VinayakAuth.getClient().from("course_enrollments").select("course_id").eq("student_id", studentId).eq("status", "active");
        if (result.error) throw result.error;
        return (result.data || []).map(function (row) { return String(row.course_id); });
    }

    async function saveStudentEnrollments(client, studentId, primaryCourseId, additionalIds) {
        const ids = Array.from(new Set([primaryCourseId].concat(additionalIds || []).map(String).filter(Boolean)));
        const existing = await client.from("course_enrollments").select("id, course_id").eq("student_id", studentId);
        if (existing.error) throw new Error("Multiple-course support is not installed. Execute supabase-multiple-student-courses.sql first.");
        const active = new Set(ids);
        await Promise.all((existing.data || []).map(function (row) { return client.from("course_enrollments").update({ status: active.has(String(row.course_id)) ? "active" : "inactive", updated_at: new Date().toISOString() }).eq("id", row.id); }));
        const result = await client.from("course_enrollments").upsert(ids.map(function (courseId) { return { student_id: studentId, course_id: courseId, status: "active", updated_at: new Date().toISOString() }; }), { onConflict: "student_id,course_id" });
        if (result.error) throw result.error;
    }

    function getSelectedMaterialCourseIds() {
        return Array.from(document.querySelectorAll('[name="materialCourseIds"]:checked'))
            .map(function (input) { return input.value; })
            .filter(Boolean);
    }

    function renderMaterialCourseChecklist(selectedIds) {
        const target = document.getElementById("materialCourseChecklist");
        if (!target) return;
        const selected = selectedIds || getSelectedMaterialCourseIds();
        const options = getCourseOptions();
        if (!options.length) {
            target.innerHTML = '<span>No courses available</span>';
            return;
        }
        target.innerHTML = options.map(function (course) {
            const checked = selected.includes(course.id) ? " checked" : "";
            return '<label class="material-course-option"><input type="checkbox" name="materialCourseIds" value="' + escapeHtml(course.id) + '"' + checked + '><span>' + escapeHtml(course.name) + '</span></label>';
        }).join("");
    }

    function getSelectedAnnouncementCourseIds() {
        return Array.from(document.querySelectorAll('[name="announcementCourseIds"]:checked'))
            .map(function (input) { return input.value; })
            .filter(Boolean);
    }

    function renderAnnouncementCourseChecklist(selectedIds) {
        const target = document.getElementById("announcementCourseChecklist");
        if (!target) return;
        const selected = selectedIds || getSelectedAnnouncementCourseIds();
        const options = getCourseOptions();
        if (!options.length) {
            target.innerHTML = '<span>No courses available</span>';
            return;
        }
        target.innerHTML = options.map(function (course) {
            const checked = selected.includes(course.id) ? " checked" : "";
            return '<label class="material-course-option"><input type="checkbox" name="announcementCourseIds" value="' + escapeHtml(course.id) + '"' + checked + '><span>' + escapeHtml(course.name) + '</span></label>';
        }).join("");
    }

    function initLucideIcons() {
        if (window.lucide && typeof window.lucide.createIcons === "function") {
            window.lucide.createIcons();
        }
    }

    function normalizeStatus(value) {
        const status = String(value || "active").trim().toLowerCase();
        return ["active", "blocked", "disabled"].includes(status) ? status : "active";
    }

    function normalizeEmiStatus(value) {
        const status = String(value || "pending").trim().toLowerCase();
        return ["pending", "paid", "overdue"].includes(status) ? status : "pending";
    }

    function getTodayDateString() {
        const today = new Date();
        return today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
    }

    function addMonths(dateString, months) {
        const date = new Date(dateString + "T00:00:00");
        date.setMonth(date.getMonth() + months);
        return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
    }

    function showAdminSection(sectionName) {
        document.querySelectorAll("[data-admin-section]").forEach(function (section) {
            section.classList.toggle("active", section.getAttribute("data-admin-section") === sectionName);
        });
        document.querySelectorAll("[data-admin-section-target]").forEach(function (button) {
            button.classList.toggle("active", button.getAttribute("data-admin-section-target") === sectionName);
        });
        document.body.classList.remove("admin-sidebar-open");
        const courseBackedSections = ["admissions", "courses", "material", "batches", "notifications", "approved-students"];
        if (courseBackedSections.includes(sectionName) || sectionName === "attendance") loadCourses();
        if (["admissions", "students", "reports", "attendance"].includes(sectionName)) ensureBatchesLoaded();
        if (sectionName === "courses") ensureMaterialLoaded();
        if (sectionName === "material") ensureMaterialLoaded();
        if (sectionName === "notifications") ensureAnnouncementsLoaded();
        if (sectionName === "enquiries") loadEnquiries(false);
        if (sectionName === "approved-students") loadApprovedStudents(false);
        if (sectionName === "batches") {
            ensureBatchesLoaded(true);
        }
        if (sectionName === "reports") {
            updateReportControls();
            renderReports();
        }
        if (sectionName === "attendance") {
            updateAttendanceControls();
            loadAttendanceDashboard();
        }
    }

    function setPanelMessage(message, type) {
        const box = document.getElementById("adminPanelMessage");
        if (!box) {
            window.alert(message);
            return;
        }
        box.hidden = false;
        box.textContent = message;
        box.className = "auth-message " + (type || "success");
        box.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }

    function clearPanelMessage() {
        const box = document.getElementById("adminPanelMessage");
        if (box) {
            box.hidden = true;
            box.textContent = "";
            box.className = "auth-message";
        }
    }

    function paginateRows(rows, key) {
        const pageSize = PAGE_SIZES[key] || 8;
        const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
        paginationState[key] = Math.max(1, Math.min(paginationState[key] || 1, totalPages));
        const start = (paginationState[key] - 1) * pageSize;
        return {
            rows: rows.slice(start, start + pageSize),
            page: paginationState[key],
            totalPages: totalPages,
            totalItems: rows.length
        };
    }

    function renderPagination(targetId, key, page, totalPages, totalItems) {
        const container = document.getElementById(targetId);
        if (!container) {
            return;
        }
        if (totalItems <= (PAGE_SIZES[key] || 8)) {
            container.innerHTML = "";
            container.hidden = true;
            return;
        }
        container.hidden = false;
        const pageButtons = [];
        const startPage = Math.max(1, page - 2);
        const endPage = Math.min(totalPages, page + 2);
        for (let current = startPage; current <= endPage; current += 1) {
            pageButtons.push(
                '<button type="button" class="erp-page-btn' + (current === page ? " active" : "") + '" data-pagination-key="' + key + '" data-pagination-page="' + current + '">' + current + "</button>"
            );
        }
        container.innerHTML = '<span class="erp-pagination-meta">Showing page ' + page + " of " + totalPages + " | " + totalItems + ' records</span><div class="erp-pagination-actions"><select data-pagination-size="' + key + '"><option value="8">8</option><option value="10">10</option><option value="25">25</option><option value="50">50</option></select><button type="button" class="erp-page-btn" data-pagination-key="' + key + '" data-pagination-page="' + Math.max(1, page - 1) + '"' + (page === 1 ? " disabled" : "") + '>Prev</button>' + pageButtons.join("") + '<button type="button" class="erp-page-btn" data-pagination-key="' + key + '" data-pagination-page="' + Math.min(totalPages, page + 1) + '"' + (page === totalPages ? " disabled" : "") + ">Next</button></div>";
        const size = container.querySelector("[data-pagination-size]");
        if (size) size.value = String(PAGE_SIZES[key] || 8);
    }

    function renderServerPagination(targetId, key) {
        const meta = serverPageState[key] || { page: paginationState[key] || 1, total_pages: 1, total: 0 };
        renderPagination(targetId, key, meta.page || 1, meta.total_pages || 1, meta.total || 0);
    }

    async function fetchAdminPage(endpoint, key, params) {
        const query = new URLSearchParams(params || {});
        query.set("page", paginationState[key] || 1);
        query.set("limit", PAGE_SIZES[key] || 25);
        const response = await apiFetch(endpoint + "?" + query.toString(), {
            method: "GET",
            headers: { "Accept": "application/json" }
        });
        const payload = await response.json().catch(function () { return {}; });
        if (!response.ok || payload.success === false) {
            throw new Error(payload.message || payload.error || "Could not load records.");
        }
        serverPageState[key] = {
            page: payload.page || 1,
            limit: payload.limit || (PAGE_SIZES[key] || 25),
            total: payload.total || 0,
            total_pages: payload.total_pages || 1,
            has_more: Boolean(payload.has_more)
        };
        return payload.rows || payload.data || [];
    }

    async function fetchAdminRows(endpoint, params) {
        const query = new URLSearchParams(params || {});
        const response = await apiFetch(endpoint + "?" + query.toString(), {
            method: "GET",
            headers: { "Accept": "application/json" }
        });
        const payload = await response.json().catch(function () { return {}; });
        if (!response.ok || payload.success === false) {
            throw new Error(payload.message || payload.error || "Could not load records.");
        }
        return payload.rows || payload.data || [];
    }

    function enquiryBadge(enquiry) {
        const type = String(enquiry.enquiry_type || "").toLowerCase();
        if (type === "course_admission") return '<span class="status-badge status-interested">GET STARTED</span>';
        if (type === "general_enquiry") return '<span class="status-badge">GENERAL ENQUIRY</span>';
        if (type === "course_enquiry") return '<span class="status-badge status-interested">Course Enquiry</span>';
        if (type === "admission_application") return '<span class="status-badge status-new">Old Application</span>';
        return '<span class="status-badge">Contact Enquiry</span>';
    }

    function normalizeWhatsAppNumber(phone) {
        const digits = String(phone || "").replace(/\D/g, "");
        const lastTen = digits.slice(-10);
        return /^[6-9]\d{9}$/.test(lastTen) ? "91" + lastTen : "";
    }

    function whatsappUrl(phone, message) {
        const number = normalizeWhatsAppNumber(phone);
        return number ? "https://wa.me/" + number + "?text=" + encodeURIComponent(message || "") : "";
    }

    function defaultEnquiryMessage(enquiry) {
        const type = String(enquiry.enquiry_type || "").toLowerCase();
        if (type === "course_admission") {
            return [
                "Hello " + (enquiry.name || "Student") + ",",
                "",
                "We have received your application for " + (enquiry.course_name_snapshot || "your selected course") + ".",
                "",
                "Your application is currently under review.",
                "",
                "Vinayak Academy & IT Solution"
            ].join("\n");
        }
        return [
            "Hello " + (enquiry.name || "Student") + ",",
            "",
            "Thank you for contacting Vinayak Academy & IT Solution.",
            "",
            "We have received your enquiry.",
            "",
            "How may we assist you further?"
        ].join("\n");
    }

    function rejectionMessage(enquiry) {
        return [
            "Hello " + (enquiry.name || "Student") + ",",
            "",
            "Your application for " + (enquiry.course_name_snapshot || "your selected course") + " at Vinayak Academy & IT Solution has been reviewed.",
            "",
            "Unfortunately, your application could not be approved at this time.",
            "",
            "Reason:",
            enquiry.rejection_reason || "Please contact our team for further information.",
            "",
            "For further information, you may contact our team.",
            "",
            "Vinayak Academy & IT Solution"
        ].join("\n");
    }

    function enquiryStatusBadge(status) {
        const clean = String(status || "new");
        return '<span class="status-badge status-' + escapeHtml(clean.replace(/_/g, "-")) + '">' + escapeHtml(clean.replace(/_/g, " ")) + '</span>';
    }

    function getEnquiryFilters() {
        return {
            search: getValue("enquirySearchInput"),
            status: getValue("enquiryStatusFilter"),
            enquiry_type: getValue("enquiryTypeFilter"),
            course: getValue("enquiryCourseFilter"),
            date_from: getValue("enquiryDateFromFilter"),
            date_to: getValue("enquiryDateToFilter"),
            sort: getValue("enquirySortFilter") || "newest"
        };
    }

    async function loadEnquiries(resetPage) {
        if (resetPage !== false) paginationState.enquiries = 1;
        try {
            enquiriesCache = await fetchAdminPage("/api/admin/enquiries", "enquiries", getEnquiryFilters());
            renderEnquiries(enquiriesCache);
        } catch (error) {
            const tbody = document.getElementById("enquiriesTableBody");
            if (tbody) tbody.innerHTML = '<tr><td colspan="9" class="admin-empty">' + escapeHtml(error.message || "Could not load enquiries.") + '</td></tr>';
            renderServerPagination("enquiriesPagination", "enquiries");
        }
    }

    function renderEnquiries(rows) {
        const tbody = document.getElementById("enquiriesTableBody");
        if (!tbody) return;
        if (!rows || !rows.length) {
            tbody.innerHTML = '<tr><td colspan="9" class="admin-empty">No enquiries found.</td></tr>';
            renderServerPagination("enquiriesPagination", "enquiries");
            return;
        }
        tbody.innerHTML = rows.map(function (enquiry) {
            const phone = String(enquiry.phone || "");
            const type = String(enquiry.enquiry_type || "").toLowerCase();
            const status = String(enquiry.status || "new").toLowerCase();
            const wa = whatsappUrl(phone, type === "course_admission" && status === "rejected" ? rejectionMessage(enquiry) : defaultEnquiryMessage(enquiry));
            const actions = [
                '<button type="button" class="table-action-btn" data-view-enquiry="' + escapeHtml(enquiry.id) + '">VIEW</button>',
                wa ? '<a class="table-action-btn" href="' + escapeHtml(wa) + '" target="_blank" rel="noopener noreferrer" data-whatsapp-open="' + escapeHtml(enquiry.id) + '">WHATSAPP</a>' : "",
                phone ? '<a class="table-action-btn" href="tel:' + escapeHtml(phone) + '">Call</a>' : "",
                type === "course_admission" && ["pending", "new"].includes(status) ? '<button type="button" class="table-action-btn success-btn" data-accept-application="' + escapeHtml(enquiry.id) + '">APPROVE</button>' : "",
                type === "course_admission" && ["pending", "new"].includes(status) ? '<button type="button" class="table-action-btn danger-btn" data-reject-application="' + escapeHtml(enquiry.id) + '">REJECT</button>' : "",
                type === "course_admission" && enquiry.student_id ? '<button type="button" class="table-action-btn" data-view-student="' + escapeHtml(enquiry.student_id) + '">Student</button>' : ""
            ].filter(Boolean).join("");
            return [
                '<tr><td data-label="Applicant"><strong>', escapeHtml(enquiry.name || "-"), "</strong><small>", escapeHtml(enquiry.email || ""), '</small></td><td data-label="Phone">',
                phone ? '<a href="tel:' + escapeHtml(phone) + '">' + escapeHtml(phone) + '</a>' : "-",
                '</td><td data-label="Course">', escapeHtml(enquiry.course_name_snapshot || enquiry.course_category || "-"), '</td><td data-label="Type">', enquiryBadge(enquiry), '</td><td data-label="Source">',
                escapeHtml(enquiry.source || "-"), '</td><td data-label="Status">', enquiryStatusBadge(enquiry.status), '</td><td data-label="Date">', escapeHtml(formatDateTime(enquiry.created_at)), '</td><td data-label="Actions">',
                actions,
                "</td></tr>"
            ].join("");
        }).join("");
        renderServerPagination("enquiriesPagination", "enquiries");
    }

    function getApprovedStudentFilters() {
        return {
            search: getValue("approvedStudentSearchInput"),
            course: getValue("approvedStudentCourseFilter"),
            status: getValue("approvedStudentStatusFilter"),
            date_from: getValue("approvedStudentDateFromFilter"),
            date_to: getValue("approvedStudentDateToFilter"),
            sort: getValue("approvedStudentSortFilter") || "newest"
        };
    }

    async function loadApprovedStudents(resetPage) {
        if (resetPage !== false) paginationState.approvedStudents = 1;
        try {
            approvedStudentsCache = await fetchAdminPage("/api/admin/approved-students", "approvedStudents", getApprovedStudentFilters());
            renderApprovedStudents(approvedStudentsCache);
        } catch (error) {
            const tbody = document.getElementById("approvedStudentsTableBody");
            if (tbody) tbody.innerHTML = '<tr><td colspan="11" class="admin-empty">' + escapeHtml(error.message || "Could not load approved students.") + '</td></tr>';
            renderServerPagination("approvedStudentsPagination", "approvedStudents");
        }
    }

    function renderApprovedStudents(rows) {
        const tbody = document.getElementById("approvedStudentsTableBody");
        if (!tbody) return;
        if (!rows || !rows.length) {
            tbody.innerHTML = '<tr><td colspan="11" class="admin-empty">No approved students found.</td></tr>';
            renderServerPagination("approvedStudentsPagination", "approvedStudents");
            return;
        }
        tbody.innerHTML = rows.map(function (row) {
            const wa = whatsappUrl(row.mobile, "Hello " + (row.student_name || "Student") + ",\n\nYour course access is active at Vinayak Academy & IT Solution.");
            const actions = [
                '<button type="button" class="table-action-btn" data-view-approved-student="' + escapeHtml(row.student_id) + '">View Student</button>',
                wa ? '<a class="table-action-btn" href="' + escapeHtml(wa) + '" target="_blank" rel="noopener noreferrer">WhatsApp</a>' : "",
                row.mobile ? '<a class="table-action-btn" href="tel:' + escapeHtml(row.mobile) + '">Call</a>' : "",
                row.course_id ? '<button type="button" class="table-action-btn" data-view-course="' + escapeHtml(row.course_id) + '">View Course</button>' : "",
                '<button type="button" class="table-action-btn" data-edit-student="' + escapeHtml(row.student_id) + '">Manage Course Access</button>',
                '<button type="button" class="table-action-btn" data-edit-student="' + escapeHtml(row.student_id) + '">Reset Password</button>',
                row.account_status === "active" ? '<button type="button" class="table-action-btn danger-btn" data-disable-student="' + escapeHtml(row.student_id) + '">Disable Account</button>' : '<button type="button" class="table-action-btn" data-edit-student="' + escapeHtml(row.student_id) + '">Enable Account</button>'
            ].filter(Boolean).join("");
            return [
                '<tr><td data-label="Student ID">', escapeHtml(row.student_id || "-"), '</td><td data-label="Name"><strong>', escapeHtml(row.student_name || "-"), "</strong></td><td data-label=\"Mobile\">",
                row.mobile ? '<a href="tel:' + escapeHtml(row.mobile) + '">' + escapeHtml(row.mobile) + '</a>' : "-",
                '</td><td data-label="Email">', escapeHtml(row.email || "-"), '</td><td data-label="Course">', escapeHtml(row.course || "-"), '</td><td data-label="Application No.">',
                escapeHtml(row.application_number || "-"), '</td><td data-label="Approval Date">', escapeHtml(formatDateTime(row.approval_date)), '</td><td data-label="Course Start">',
                escapeHtml(row.course_start_date || "-"), '</td><td data-label="Account">', enquiryStatusBadge(row.account_status || "active"), '</td><td data-label="Access">',
                enquiryStatusBadge(row.course_access_status || "inactive"), '</td><td data-label="Actions">', actions, "</td></tr>"
            ].join("");
        }).join("");
        renderServerPagination("approvedStudentsPagination", "approvedStudents");
    }

    function detailRow(label, value) {
        if (value === null || value === undefined || String(value).trim() === "") return "";
        return '<div><strong>' + escapeHtml(label) + '</strong><span>' + escapeHtml(value || "-") + '</span></div>';
    }

    function prefillAdmissionFromEnquiry(enquiry) {
        setupAdmissionDefaults();
        setValue("newStudentName", enquiry.name || "");
        setValue("newFatherName", enquiry.father_guardian_name || "");
        setValue("newMobile", String(enquiry.phone || "").replace(/\D/g, "").slice(-10));
        setValue("newAlternateMobile", String(enquiry.alternate_phone || "").replace(/\D/g, "").slice(-10));
        setValue("newEmail", enquiry.email || "");
        setValue("newAddress", [enquiry.address, enquiry.city, enquiry.state, enquiry.pin_code].filter(Boolean).join(", "));
        if (enquiry.course_name_snapshot) setValue("newStudentCourse", enquiry.course_name_snapshot);
        const courseSelect = document.getElementById("newStudentCourse");
        if (courseSelect) courseSelect.dispatchEvent(new Event("change"));
        setAdmissionStep(1);
        showAdminSection("admissions");
        setPanelMessage("Enquiry details prefilled. Complete course, batch, fees and EMI before saving admission.", "success");
    }

    function generateTemporaryPassword() {
        const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
        const lower = "abcdefghijkmnopqrstuvwxyz";
        const digits = "23456789";
        const safe = "@#$";
        const all = upper + lower + digits + safe;
        function pick(chars) {
            return chars[Math.floor(Math.random() * chars.length)];
        }
        const chars = [pick(upper), pick(lower), pick(digits), pick(safe)];
        while (chars.length < 12) chars.push(pick(all));
        return chars.sort(function () { return Math.random() - 0.5; }).join("");
    }

    function closeModal(id) {
        const modal = document.getElementById(id);
        if (modal) modal.hidden = true;
    }

    function openApprovalModal(id, existingStudentId) {
        const enquiry = enquiriesCache.find(function (item) { return String(item.id) === String(id); }) || {};
        approvalContext = { enquiry: enquiry, existingStudentId: existingStudentId || "" };
        setValue("approvalApplicationId", id);
        setValue("approvalStudentId", existingStudentId || generateStudentId());
        setValue("approvalTemporaryPassword", existingStudentId ? "" : generateTemporaryPassword());
        setValue("approvalCourse", enquiry.course_name_snapshot || enquiry.course_id || "");
        setValue("approvalStartDate", getTodayDateString());
        setValue("approvalEndDate", "");
        setValue("approvalBatchId", "");
        setValue("approvalLearningMode", enquiry.preferred_learning_mode || "");
        setValue("approvalAccountStatus", "active");
        const passwordField = document.getElementById("approvalTemporaryPassword");
        if (passwordField) passwordField.required = !existingStudentId;
        const summary = document.getElementById("approvalSummary");
        if (summary) {
            summary.innerHTML = [
                detailRow("Student", enquiry.name),
                detailRow("Mobile", enquiry.phone),
                detailRow("Email", enquiry.email),
                detailRow("Course", enquiry.course_name_snapshot),
                detailRow("Application Number", enquiry.enquiry_number),
                existingStudentId ? detailRow("Existing Student", existingStudentId) : ""
            ].join("");
        }
        const modal = document.getElementById("approvalModal");
        if (modal) modal.hidden = false;
    }

    function openRejectionModal(id) {
        setValue("rejectionApplicationId", id);
        setValue("rejectionReasonSelect", "");
        setValue("rejectionOtherReason", "");
        const wrap = document.getElementById("rejectionOtherWrap");
        if (wrap) wrap.hidden = true;
        const modal = document.getElementById("rejectionModal");
        if (modal) modal.hidden = false;
    }

    function showCredentialResult(payload) {
        const student = payload.student || {};
        const password = payload.temporary_password || "";
        const message = payload.credential_message || "";
        const whatsapp = payload.whatsapp_url || "";
        const lines = [
            "APPLICATION ACCEPTED",
            "",
            "Student Name: " + (student.name || "-"),
            "Student ID: " + (student.id || "-"),
            password ? "Temporary Password: " + password : "Existing student account used. No new password generated.",
            "Course: " + (student.course || "-")
        ];
        window.alert(lines.join("\n"));
        if (message && navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(message).catch(function () {});
        }
        if (whatsapp && window.confirm("Open WhatsApp credential message?")) {
            window.open(whatsapp, "_blank", "noopener,noreferrer");
        }
    }

    async function submitApprovalForm(event) {
        event.preventDefault();
        const id = getValue("approvalApplicationId");
        const existingStudentId = approvalContext && approvalContext.existingStudentId;
        const enquiry = approvalContext && approvalContext.enquiry ? approvalContext.enquiry : (enquiriesCache.find(function (item) { return String(item.id) === String(id); }) || {});
        const studentId = getValue("approvalStudentId");
        const temporaryPassword = getValue("approvalTemporaryPassword");
        if (!existingStudentId && (!studentId || !temporaryPassword)) {
            setPanelMessage("Student ID and temporary password are required.", "error");
            return;
        }
        const body = {
            student_id: studentId,
            temporary_password: temporaryPassword,
            course: enquiry.course_id || enquiry.course_name_snapshot || "",
            batch_id: getValue("approvalBatchId"),
            start_date: getValue("approvalStartDate"),
            end_date: getValue("approvalEndDate"),
            preferred_learning_mode: getValue("approvalLearningMode") || enquiry.preferred_learning_mode || "",
            account_status: getValue("approvalAccountStatus") || "active"
        };
        if (existingStudentId) {
            body.existing_student_id = existingStudentId;
            delete body.student_id;
            delete body.temporary_password;
        }
        try {
            const response = await apiFetch("/api/admin/enquiries/" + encodeURIComponent(id) + "/accept", {
                method: "POST",
                headers: { "Content-Type": "application/json", "Accept": "application/json" },
                body: JSON.stringify(body)
            });
            const payload = await response.json().catch(function () { return {}; });
            if (response.status === 409 && payload.can_assign_existing && payload.existing_student) {
                const existing = payload.existing_student;
                const assign = window.confirm("Existing student account found: " + existing.id + " - " + (existing.name || "") + ". Assign this course to existing student?");
                if (assign) {
                    openApprovalModal(id, existing.id);
                }
                return;
            }
            if (!response.ok || payload.success === false) throw new Error(payload.message || payload.error || "Could not accept application.");
            closeModal("approvalModal");
            showCredentialResult(payload);
            await loadEnquiries(false);
            await loadApprovedStudents(false);
            await applyStudentFilter(false);
        } catch (error) {
            setPanelMessage(error.message || "Could not accept application.", "error");
        }
    }

    async function submitRejectionForm(event) {
        event.preventDefault();
        const id = getValue("rejectionApplicationId");
        const selected = getValue("rejectionReasonSelect");
        const reason = selected === "Other" ? getValue("rejectionOtherReason") : selected;
        if (!reason) {
            setPanelMessage("Rejection reason is required.", "error");
            return;
        }
        try {
            const response = await apiFetch("/api/admin/enquiries/" + encodeURIComponent(id) + "/reject", {
                method: "POST",
                headers: { "Content-Type": "application/json", "Accept": "application/json" },
                body: JSON.stringify({ rejection_reason: reason })
            });
            const payload = await response.json().catch(function () { return {}; });
            if (!response.ok || payload.success === false) throw new Error(payload.message || payload.error || "Could not reject application.");
            closeModal("rejectionModal");
            window.alert("APPLICATION REJECTED\n\nReason: " + reason);
            if (payload.whatsapp_url && window.confirm("Open WhatsApp rejection message?")) {
                window.open(payload.whatsapp_url, "_blank", "noopener,noreferrer");
            }
            await loadEnquiries(false);
        } catch (error) {
            setPanelMessage(error.message || "Could not reject application.", "error");
        }
    }

    function openApprovedStudentDetails(studentId) {
        const row = approvedStudentsCache.find(function (item) { return String(item.student_id) === String(studentId); });
        if (!row) {
            renderProfile(studentId);
            return;
        }
        showAdminSection("students");
        renderProfile(studentId);
        setPanelMessage("Approved application " + (row.application_number || "-") + " | Approved: " + (formatDateTime(row.approval_date) || "-") + " | Course access: " + (row.course_access_status || "-"), "success");
    }

    async function openEnquiryDetails(id) {
        try {
            const response = await apiFetch("/api/admin/enquiries/" + encodeURIComponent(id), { headers: { "Accept": "application/json" } });
            const payload = await response.json().catch(function () { return {}; });
            if (!response.ok || payload.success === false) throw new Error(payload.message || "Could not load enquiry.");
            const enquiry = payload.enquiry || {};
            setValue("activeEnquiryId", enquiry.id || "");
            setValue("enquiryDetailStatus", enquiry.status || "new");
            setValue("enquiryDetailPriority", enquiry.priority || "normal");
            setValue("enquiryFollowUpDate", enquiry.follow_up_date || "");
            setValue("enquiryAssignedTo", enquiry.assigned_to || "");
            setValue("enquiryAdminNotes", enquiry.admin_notes || "");
            const phone = String(enquiry.phone || "").replace(/\D/g, "");
            const wa = phone ? "https://wa.me/91" + phone.slice(-10) : "";
            const body = document.getElementById("enquiryDetailsBody");
            if (body) {
                const type = String(enquiry.enquiry_type || "").toLowerCase();
                const status = String(enquiry.status || "new").toLowerCase();
                const detailWa = whatsappUrl(enquiry.phone, type === "course_admission" && status === "rejected" ? rejectionMessage(enquiry) : defaultEnquiryMessage(enquiry));
                const applicationActions = type === "course_admission" && ["pending", "new"].includes(status)
                    ? '<div><strong>Application Actions</strong><span><button type="button" class="table-action-btn success-btn" data-accept-application="' + escapeHtml(enquiry.id) + '">APPROVE</button> <button type="button" class="table-action-btn danger-btn" data-reject-application="' + escapeHtml(enquiry.id) + '">REJECT</button></span></div>'
                    : "";
                const convertButton = type === "course_enquiry"
                    ? '<div><strong>Admission</strong><span><button type="button" class="table-action-btn" data-convert-enquiry="' + escapeHtml(enquiry.id) + '">Convert to Admission</button></span></div>'
                    : "";
                let customFields = enquiry.form_data;
                if (typeof customFields === "string") {
                    try { customFields = JSON.parse(customFields); } catch (error) { customFields = {}; }
                }
                customFields = customFields && typeof customFields === "object" ? customFields : {};
                const configuredKeys = new Set(["name", "phone", "email", "subject", "message", "enquiry_type_option", "consent", "selected_course", "selected_course_name"]);
                const customFieldRows = Object.keys(customFields).filter(function (key) { return !configuredKeys.has(key); }).map(function (key) {
                    return detailRow(key.replace(/_/g, " ").replace(/\b\w/g, function (letter) { return letter.toUpperCase(); }), customFields[key]);
                }).join("");
                const enquiryTypeValue = customFields.enquiry_type_option || enquiry.course_category;
                body.innerHTML = [
                    applicationActions,
                    detailRow("Student Name", enquiry.name),
                    detailRow("Father / Guardian", enquiry.father_guardian_name),
                    detailRow("Mobile", enquiry.phone),
                    detailRow("Mobile Verified", enquiry.mobile_verified ? "Yes" : "No"),
                    detailRow("Alternate Number", enquiry.alternate_phone),
                    detailRow("Email", enquiry.email),
                    detailRow("Subject", enquiry.subject),
                    detailRow("Date of Birth", enquiry.date_of_birth),
                    detailRow("Gender", enquiry.gender),
                    detailRow("Address", [enquiry.address, enquiry.city, enquiry.state, enquiry.pin_code].filter(Boolean).join(", ")),
                    detailRow("Course Category", enquiry.course_category),
                    detailRow("Enquiry Type", enquiryTypeValue),
                    detailRow("Selected Course", enquiry.course_name_snapshot),
                    customFieldRows,
                    detailRow("Preferred Contact Time", enquiry.preferred_contact_time),
                    detailRow("Qualification", enquiry.qualification),
                    detailRow("Learning Mode", enquiry.preferred_learning_mode),
                    detailRow("Approved By", enquiry.approved_by || enquiry.accepted_by),
                    detailRow("Approved At", formatDateTime(enquiry.approved_at || enquiry.accepted_at)),
                    detailRow("Accepted By", enquiry.accepted_by),
                    detailRow("Accepted At", formatDateTime(enquiry.accepted_at)),
                    detailRow("Rejected By", enquiry.rejected_by),
                    detailRow("Rejected At", formatDateTime(enquiry.rejected_at)),
                    detailRow("Rejection Reason", enquiry.rejection_reason),
                    detailRow("Student ID", enquiry.student_id),
                    detailRow("Credentials Status", enquiry.credentials_status),
                    detailRow("Message", enquiry.message),
                    detailRow("Consent", enquiry.consent_given ? "Yes" : "No"),
                    detailRow("Source", enquiry.source),
                    detailRow("Created", formatDateTime(enquiry.created_at)),
                    detailRow("Updated", formatDateTime(enquiry.updated_at)),
                    convertButton,
                    '<div><strong>Contact Actions</strong><span>' + (enquiry.phone ? '<a class="table-action-btn" href="tel:' + escapeHtml(enquiry.phone) + '">Call</a> ' : "") + (enquiry.email ? '<a class="table-action-btn" href="mailto:' + escapeHtml(enquiry.email) + '">Email</a> ' : "") + (detailWa ? '<a class="table-action-btn" href="' + escapeHtml(detailWa) + '" target="_blank" rel="noopener noreferrer">WhatsApp</a>' : "") + '</span></div>'
                ].join("");
            }
            const card = document.getElementById("enquiryDetailsCard");
            if (card) {
                card.hidden = false;
                card.scrollIntoView({ behavior: "smooth", block: "start" });
            }
        } catch (error) {
            setPanelMessage(error.message || "Could not open enquiry.", "error");
        }
    }

    async function saveEnquiryUpdate(event) {
        event.preventDefault();
        const id = getValue("activeEnquiryId");
        if (!id) return;
        try {
            const response = await apiFetch("/api/admin/enquiries/" + encodeURIComponent(id), {
                method: "PATCH",
                headers: { "Content-Type": "application/json", "Accept": "application/json" },
                body: JSON.stringify({
                    status: getValue("enquiryDetailStatus"),
                    priority: getValue("enquiryDetailPriority"),
                    follow_up_date: getValue("enquiryFollowUpDate"),
                    assigned_to: getValue("enquiryAssignedTo"),
                    admin_notes: getValue("enquiryAdminNotes")
                })
            });
            const payload = await response.json().catch(function () { return {}; });
            if (!response.ok || payload.success === false) throw new Error(payload.message || "Could not update enquiry.");
            setPanelMessage("Enquiry updated.", "success");
            loadEnquiries(false);
            openEnquiryDetails(id);
        } catch (error) {
            setPanelMessage(error.message || "Could not update enquiry.", "error");
        }
    }

    async function fetchDashboardStats(useDashboardFilter) {
        const params = new URLSearchParams();
        if (useDashboardFilter) {
            const course = getValue("dashboardCourseFilter");
            if (course) params.set("course", course);
        }
        const path = "/api/admin/dashboard/stats" + (params.toString() ? "?" + params.toString() : "");
        const response = await apiFetch(path, {
            method: "GET",
            headers: { "Accept": "application/json" }
        });
        const payload = await response.json().catch(function () { return {}; });
        if (!response.ok || payload.success === false) {
            throw new Error(payload.message || payload.error || "Could not load dashboard statistics.");
        }
        if (!payload.stats) {
            throw new Error("Dashboard statistics response did not include stats.");
        }
        return {
            stats: payload.stats || {},
            lists: payload.lists || {}
        };
    }

    async function refreshDashboardStats() {
        try {
            dashboardStatsCache = await fetchDashboardStats(true);
            renderDashboard();
        } catch (error) {
            console.error("Dashboard statistics fetch failed", error);
            setPanelMessage(error.message || "Could not load dashboard statistics.", "error");
        }
    }

    async function fetchStudents() {
        const rows = await fetchAdminPage("/api/admin/students", "students", {
            search: getValue("studentSearchInput"),
            course: getValue("studentCourseFilter"),
            batch_id: getValue("studentBatchFilter"),
            status: getValue("studentStatusFilter")
        });
        return (rows || []).map(function (student) {
            return Object.assign({}, student, {
                course: window.VinayakAuth.normalizeSingleCourse(student.course),
                batch_id: student[DB.students.batchId] || "",
                batch: student[DB.students.batchText] || getBatchLabelById(student[DB.students.batchId]) || "",
                account_status: normalizeStatus(student.account_status || (student.fees_status === "due" ? "blocked" : "active")),
                fees_status: window.VinayakAuth.normalizeFeesStatus(student.fees_status),
                due_date: window.VinayakAuth.normalizeDateValue(student.due_date),
                payment_note: student.payment_note || ""
            });
        });
    }

    async function fetchTable(tableName, options) {
        const settings = options || {};
        const columns = settings.columns || TABLE_COLUMNS[tableName];
        if (!columns) {
            throw new Error("No column allowlist configured for " + tableName);
        }
        let query = window.VinayakAuth.getClient()
            .from(tableName)
            .select(columns);
        if (settings.orderBy) {
            query = query.order(settings.orderBy, { ascending: Boolean(settings.ascending) });
        }
        if (settings.limit) {
            query = query.limit(settings.limit);
        }
        const { data, error } = await query;
        if (error) {
            throw error;
        }
        return data || [];
    }

    async function fetchOptionalTable(tableName, options) {
        try {
            return await fetchTable(tableName, options);
        } catch (error) {
            console.warn("Optional table fetch failed", tableName, error);
            return [];
        }
    }

    async function ensureMaterialLoaded(force) {
        if (!force && loadedAdminTables.material) {
            renderMaterials();
            renderCourses();
            return;
        }
        try {
            await loadMaterialManagerRows();
        } catch (error) {
            console.error("R2 study material manager load failed", error);
            notesCache = [];
            materialCoursesCache = [];
            setPanelMessage(error.message || "Could not load R2 study material.", "error");
        }
        loadedAdminTables.material = true;
        renderMaterials();
        renderCourses();
    }

    async function loadMaterialManagerRows() {
        const response = await apiFetch("/api/admin/materials", {
            method: "GET",
            headers: { "Accept": "application/json" }
        });
        const result = await response.json().catch(function () { return {}; });
        if (!response.ok || !result.success) {
            throw new Error(result.message || result.error || "Could not load R2 study material.");
        }
        notesCache = result.materials || [];
        materialCoursesCache = result.material_courses || [];
    }

    async function ensureAnnouncementsLoaded(force) {
        if (!force && loadedAdminTables.announcements) {
            renderAnnouncementsAdmin();
            return;
        }
        announcementsCache = await fetchAdminPage("/api/admin/announcements", "announcements", {
            search: getValue("announcementSearchInput")
        });
        loadedAdminTables.announcements = true;
        renderAnnouncementsAdmin();
    }

    async function ensurePaymentsLoaded(force) {
        if (!force && loadedAdminTables.payments) return paymentsCache;
        paymentsCache = await fetchAdminPage("/api/admin/payments", "payments", {});
        loadedAdminTables.payments = true;
        return paymentsCache;
    }

    async function ensureBatchesLoaded(force) {
        if (!force && loadedAdminTables.batches) {
            updateBatchControls();
            renderBatches();
            return batchesCache;
        }
        try {
            batchesCache = await fetchOptionalTable(DB.batches.table, { columns: "id, course_id, batch_name, timing, status", orderBy: DB.batches.name, ascending: true });
            loadedAdminTables.batches = true;
        } catch (error) {
            console.error("Batch loading failed", error);
            batchesCache = [];
            setPanelMessage(error.message || "Could not load batches.", "error");
        }
        updateBatchControls();
        renderBatches();
        return batchesCache;
    }

    async function loadCourses(force) {
        console.info("[EnquiryBuilder] course fetch called", { force: Boolean(force), cached: coursesCache.length });
        if (!force && coursesCache.length) {
            updateCourseControls();
            renderEnquiryCourses();
            console.info("[EnquiryBuilder] course fetch reused cache", coursesCache.length);
            renderCourses();
            return coursesCache;
        }
        var courseRequestSettled = false;
        try {
            const courseClient = window.VinayakAuth.getClient();
            console.info("[EnquiryBuilder] course API query", "courses.select(id,course_name,duration,total_fee,description,created_at)");
            const { data, error } = await courseClient
                .from("courses")
                .select("id, course_name, duration, total_fee, description, created_at")
                .order("course_name", { ascending: true });
            if (error) {
                throw error;
            }
            console.info("[EnquiryBuilder] course response", { rows: Array.isArray(data) ? data.length : -1, firstKeys: data && data[0] ? Object.keys(data[0]) : [] });
            coursesCache = data || [];
            updateCourseControls();
            renderEnquiryCourses();
            courseRequestSettled = true;
            console.info("[EnquiryBuilder] course state/render completed", coursesCache.length);
            renderCourses();
            return coursesCache;
        } catch (error) {
            console.error("Course loading failed", error);
            coursesCache = [];
            updateCourseControls("Could not load courses");
            var enquiryCourses = document.getElementById("enquiryCourseChecklist");
            if (enquiryCourses) enquiryCourses.innerHTML = '<p class="admin-note admin-error">Could not load courses: ' + escapeHtml(error && error.message ? error.message : "Supabase query failed") + '</p>';
            renderCourses();
            setPanelMessage(error && error.message ? error.message : "Could not load courses.", "error");
            return [];
        } finally {
            console.info("[EnquiryBuilder] course fetch finished", { settled: courseRequestSettled, count: coursesCache.length });
        }
    }

    function getStudentFees(studentId) {
        return feesCache.find(function (fee) {
            return String(fee.student_id || fee.studentId || "") === String(studentId);
        }) || {};
    }

    function getStudentEmis(studentId) {
        return emisCache
            .filter(function (emi) {
                return String(emi.student_id || emi.studentId || "") === String(studentId);
            })
            .sort(function (a, b) {
                return Number(a.emi_number || 0) - Number(b.emi_number || 0);
            });
    }

    function replaceStudentEmisInCache(studentId, rows) {
        emisCache = emisCache.filter(function (emi) {
            return String(emi.student_id || emi.studentId || "") !== String(studentId);
        }).concat(rows || []);
    }

    function replaceStudentPaymentsInCache(studentId, rows) {
        paymentsCache = paymentsCache.filter(function (payment) {
            return String(payment.student_id || payment.studentId || "") !== String(studentId);
        }).concat(rows || []);
    }

    function getStudentPayments(studentId) {
        return paymentsCache
            .filter(function (payment) {
                return String(payment.student_id || payment.studentId || "") === String(studentId);
            })
            .sort(function (a, b) {
                return String(b.payment_date || b.created_at || "").localeCompare(String(a.payment_date || a.created_at || ""));
            });
    }

    function getStudentById(studentId) {
        return studentsCache.find(function (student) {
            return String(getIdentifier(student)) === String(studentId);
        });
    }

    function updateRemainingFee() {
        const totalFee = toNumber(getValue("newTotalFee"));
        const admissionFee = toNumber(getValue("newAdmissionFee"));
        const remaining = Math.max(totalFee - admissionFee, 0);
        setValue("newRemainingFee", remaining.toFixed(2));
        setValue("autoRemainingFee", remaining.toFixed(2));
    }

    function generateStudentId() {
        const stamp = new Date();
        return "VA" + String(stamp.getFullYear()).slice(2) + String(stamp.getMonth() + 1).padStart(2, "0") + String(stamp.getDate()).padStart(2, "0") + String(Math.floor(Math.random() * 900) + 100);
    }

    function validateMobile(value, required) {
        if (!value && !required) {
            return true;
        }
        return /^[6-9]\d{9}$/.test(value);
    }

    function buildAutoEmis() {
        const remaining = toNumber(getValue("newRemainingFee"));
        const count = Math.max(1, Math.floor(toNumber(getValue("autoEmiCount"))));
        const firstDueDate = getValue("autoFirstDueDate");
        if (remaining <= 0) {
            return [];
        }
        if (!firstDueDate) {
            throw new Error("Select the first EMI due date.");
        }
        const baseAmount = Math.floor((remaining / count) * 100) / 100;
        let allocated = 0;
        return Array.from({ length: count }, function (_, index) {
            const amount = index === count - 1 ? Number((remaining - allocated).toFixed(2)) : baseAmount;
            allocated += amount;
            return { emi_number: index + 1, amount: amount, due_date: addMonths(firstDueDate, index), status: "pending" };
        });
    }

    function readManualEmis() {
        const rows = Array.from(document.querySelectorAll("#admissionEmiBody tr"));
        return rows.filter(function (row) {
            return row.querySelector("[data-emi-number]");
        }).map(function (row) {
            return {
                emi_number: Math.floor(toNumber(row.querySelector("[data-emi-number]").value)),
                amount: toNumber(row.querySelector("[data-emi-amount]").value),
                due_date: row.querySelector("[data-emi-date]").value,
                status: normalizeEmiStatus(row.querySelector("[data-emi-status]").value)
            };
        }).filter(function (emi) {
            return emi.emi_number && emi.amount > 0 && emi.due_date;
        });
    }

    function renderAdmissionEmis(emis, editable) {
        const tbody = document.getElementById("admissionEmiBody");
        if (!tbody) {
            return;
        }
        tbody.innerHTML = "";
        if (!emis.length) {
            tbody.innerHTML = '<tr><td colspan="5" class="admin-empty">No EMI rows yet.</td></tr>';
            return;
        }
        emis.forEach(function (emi) {
            const row = document.createElement("tr");
            if (editable) {
                row.innerHTML = [
                    '<td><input data-emi-number type="number" min="1" value="', escapeHtml(emi.emi_number), '"></td>',
                    '<td><input data-emi-amount type="number" min="0" step="0.01" value="', escapeHtml(emi.amount), '"></td>',
                    '<td><input data-emi-date type="date" value="', escapeHtml(emi.due_date), '"></td>',
                    '<td><select data-emi-status><option value="pending">Pending</option><option value="paid">Paid</option><option value="overdue">Overdue</option></select></td>',
                    '<td><button type="button" class="table-action-btn" data-remove-emi>Remove</button></td>'
                ].join("");
                row.querySelector("[data-emi-status]").value = emi.status;
            } else {
                row.innerHTML = "<td>" + escapeHtml(emi.emi_number) + "</td><td>" + money(emi.amount) + "</td><td>" + escapeHtml(emi.due_date) + "</td><td><span class=\"status-badge status-due\">" + escapeHtml(emi.status) + "</span></td><td>-</td>";
            }
            tbody.appendChild(row);
        });
    }

    function validateAdmission(studentId, mobile, alternateMobile, totalFee, admissionFee, remainingFee, emis) {
        if (!studentId || !getValue("newStudentName") || !getValue("newFatherName") || !mobile || !getValue("newStudentCourse") || !getValue("newBatch") || !getValue("newAdmissionDate") || !getValue("newCourseDuration") || !getValue("newStudentPassword")) {
            throw new Error("Fill all required admission fields.");
        }
        if (!validateMobile(mobile, true) || !validateMobile(alternateMobile, false)) {
            throw new Error("Enter a valid 10 digit Indian mobile number.");
        }
        if (totalFee <= 0 || admissionFee < 0 || admissionFee > totalFee) {
            throw new Error("Enter valid fee amounts.");
        }
        const emiTotal = emis.reduce(function (sum, emi) {
            return sum + toNumber(emi.amount);
        }, 0);
        if (emiTotal > remainingFee + 0.01) {
            throw new Error("EMI total cannot exceed remaining fee.");
        }
        if (remainingFee > 0 && Math.abs(emiTotal - remainingFee) > 0.01) {
            throw new Error("EMI total must match remaining fee.");
        }
    }

    async function addStudent(event) {
        event.preventDefault();
        clearPanelMessage();

        try {
            updateRemainingFee();

            const studentId = getValue("newStudentId");
            const totalFee = toNumber(getValue("newTotalFee"));
            const admissionFee = toNumber(getValue("newAdmissionFee"));
            const remainingFee = toNumber(getValue("newRemainingFee"));
            const selectedBatch = getBatchById(getValue("newBatch"));
            const selectedCourseId = getSelectedCourseIdFromStudentSelect("newStudentCourse");
            const additionalCourseIds = getSelectedAdditionalCourseIds("newStudentAdditionalCourses").filter(function (id) { return id !== selectedCourseId; });

            const emis = emiMode === "auto" ? buildAutoEmis() : readManualEmis();

            validateAdmission(studentId, getValue("newMobile"), getValue("newAlternateMobile"), totalFee, admissionFee, remainingFee, emis);

            const client = window.VinayakAuth.getClient();
            const { data: existing, error: existingError } = await client
                .from(window.VinayakAuth.getStudentsTableName())
                .select(window.VinayakAuth.getStudentIdentifierColumn())
                .eq(window.VinayakAuth.getStudentIdentifierColumn(), studentId)
                .limit(1);
            if (existingError) {
                throw existingError;
            }
            if (existing && existing.length) {
                throw new Error("Student ID already exists.");
            }

            const firstDue = emis.length ? emis[0].due_date : null;
            const passwordHash = await hashPasswordForStorage(getValue("newStudentPassword"));
            const studentPayload = {
                id: studentId,
                password: passwordHash,
                name: getValue("newStudentName"),
                father_name: getValue("newFatherName"),
                mobile: getValue("newMobile"),
                alternate_mobile: getValue("newAlternateMobile") || null,
                email: getValue("newEmail") || null,
                address: getValue("newAddress"),
                course: window.VinayakAuth.normalizeSingleCourse(getValue("newStudentCourse")),
                course_id: selectedCourseId || null,
                batch_id: getValue("newBatch"),
                batch: selectedBatch ? getBatchName(selectedBatch) : "",
                admission_date: getValue("newAdmissionDate"),
                course_duration: getValue("newCourseDuration"),
                account_status: normalizeStatus(getValue("newAccountStatus")),
                fees_status: normalizeStatus(getValue("newAccountStatus")) === "active" ? "paid" : "due",
                due_date: firstDue,
                payment_note: remainingFee > 0 ? "EMI schedule created" : "Fee paid in full"
            };

            const { error: studentError } = await client.from(window.VinayakAuth.getStudentsTableName()).insert([studentPayload]);
            if (studentError) {
                throw studentError;
            }
            await saveStudentEnrollments(client, studentId, selectedCourseId, additionalCourseIds);

            const feePayload = {
                student_id: studentId,
                total_fee: totalFee,
                admission_fee: admissionFee,
                remaining_fee: remainingFee,
                paid_amount: admissionFee,
                status: remainingFee > 0 ? "pending" : "paid"
            };
            const { error: feeError } = await client.from("student_fees").insert([feePayload]);
            if (feeError) {
                throw feeError;
            }

            if (emis.length) {
                const emiPayload = emis.map(function (emi) {
                    return Object.assign({}, emi, {
                        student_id: studentId,
                        paid_date: emi.status === "paid" ? getTodayDateString() : null
                    });
                });
                const { error: emiError } = await client.from("emis").insert(emiPayload);
                if (emiError) {
                    throw emiError;
                }
            }

            document.getElementById("addStudentForm").reset();
            setupAdmissionDefaults();
            setPanelMessage("Admission completed and EMI schedule created.", "success");
            await refreshAll();
            showAdminSection("students");
        } catch (error) {
            console.error("Admission failed", error);
            setPanelMessage(error && error.message ? error.message : "Could not complete admission.", "error");
        }
    }

    function renderStudents(students) {
        const tbody = document.getElementById("studentsTableBody");
        if (!tbody) {
            return;
        }
        tbody.innerHTML = "";
        if (!students.length) {
            tbody.innerHTML = '<tr><td colspan="7" class="admin-empty">No students found.</td></tr>';
            renderServerPagination("studentsPagination", "students");
            return;
        }
        students.forEach(function (student) {
            const id = getIdentifier(student);
            const batchName = getStudentBatchName(student);
            const enrolledCourses = Array.isArray(student.enrolled_courses) && student.enrolled_courses.length
                ? student.enrolled_courses.map(function (course) { return course.course_name || course.name || course.title || ""; }).filter(Boolean).join(", ")
                : student.course || "-";
            const row = document.createElement("tr");
            row.innerHTML = [
                "<td>", escapeHtml(id), "</td><td>", escapeHtml(student.name || "-"), "</td><td>", escapeHtml(student.mobile || "-"),
                "</td><td>", escapeHtml(enrolledCourses), "</td><td>", escapeHtml(batchName || "-"), "</td>",
                '<td><span class="status-badge ', student.account_status === "active" ? "status-paid" : "status-due", '">', escapeHtml(student.account_status), "</span></td>",
                '<td><div class="erp-row-actions">',
                '<button type="button" class="table-action-btn" data-view-student="', escapeHtml(id), '">View</button>',
                '<button type="button" class="table-action-btn" data-edit-student="', escapeHtml(id), '">Edit</button>',
                '<button type="button" class="table-action-btn" data-disable-student="', escapeHtml(id), '">Disable</button>',
                "</div></td>"
            ].join("");
            tbody.appendChild(row);
        });
        renderServerPagination("studentsPagination", "students");
    }

    function updateBatchFilter() {
        const filter = document.getElementById("studentBatchFilter");
        if (!filter) {
            return;
        }
        const current = filter.value;
        const courseName = getValue("studentCourseFilter");
        const courseId = courseName ? getCourseIdByName(courseName) : "";
        const batches = getBatchOptionsForCourse(courseId, false);
        filter.innerHTML = '<option value="">All</option>' + batches.map(function (batch) {
            return '<option value="' + escapeHtml(batch.value) + '">' + escapeHtml(batch.label) + "</option>";
        }).join("");
        filter.value = batches.some(function (batch) { return batch.value === current; }) ? current : "";
    }

    async function applyStudentFilter(resetPage) {
        if (resetPage !== false) {
            paginationState.students = 1;
        }
        try {
            studentsCache = await fetchStudents();
            renderStudents(studentsCache);
        } catch (error) {
            console.error("Student page fetch failed", error);
            setPanelMessage(error.message || "Could not load students.", "error");
        }
    }

    function renderList(targetId, items, emptyMessage, renderItem) {
        const target = document.getElementById(targetId);
        if (!target) {
            return;
        }
        target.innerHTML = items.length ? items.map(renderItem).join("") : '<div class="erp-empty">' + escapeHtml(emptyMessage) + "</div>";
    }

    function renderDashboard() {
        const dashboardPayload = dashboardStatsCache || globalStatsCache || {};
        const stats = dashboardPayload.stats || {};
        const lists = dashboardPayload.lists || {};
        const recentAdmissions = Array.isArray(lists.recent_admissions) ? lists.recent_admissions : [];
        const dueEmiStudents = Array.isArray(lists.due_emi_students) ? lists.due_emi_students : [];
        const pendingEmis = Array.isArray(lists.pending_emis) ? lists.pending_emis : [];
        const todayDueEmis = Array.isArray(lists.today_due_emis) ? lists.today_due_emis : [];

        setText("statTotalStudents", stats.total_students ?? 0);
        setText("statActiveStudents", stats.active_students ?? 0);
        setText("statBlockedStudents", stats.blocked_students ?? 0);
        setText("statPendingEmi", stats.pending_emi ?? 0);
        setText("statPaidEmi", stats.paid_emi ?? 0);
        setText("statTodayDue", stats.today_due_emi ?? 0);
        setText("statNewEnquiries", stats.new_enquiries ?? 0);
        setText("statPendingAdmissions", stats.pending_admissions ?? 0);
        setText("statApprovedStudents", stats.approved_students ?? 0);
        setText("statRejectedApplications", stats.rejected_applications ?? 0);

        renderList("recentStudentsList", recentAdmissions, "No admissions yet.", function (student) {
            return '<div class="erp-list-item"><span><strong>' + escapeHtml(student.name || getIdentifier(student)) + '</strong><small>' + escapeHtml(student.admission_date || student.course || "-") + '</small></span><span>' + escapeHtml(student.course || "-") + "</span></div>";
        });
        renderList("dueEmiStudentsList", dueEmiStudents, "No due EMI students.", function (student) {
            return '<div class="erp-list-item"><span><strong>' + escapeHtml(student.name || getIdentifier(student)) + '</strong><small>' + escapeHtml(getIdentifier(student)) + '</small></span><span class="status-badge status-due">Due</span></div>';
        });
        renderList("pendingEmiList", pendingEmis, "No pending EMIs.", function (emi) {
            return '<div class="erp-list-item"><span><strong>' + escapeHtml(emi.student_id) + ' - EMI ' + escapeHtml(emi.emi_number) + '</strong><small>' + escapeHtml(emi.due_date || "-") + '</small></span><span>' + money(emi.amount) + "</span></div>";
        });
        renderList("todayDueList", todayDueEmis, "No EMIs due today.", function (emi) {
            return '<div class="erp-list-item"><span><strong>' + escapeHtml(emi.student_id) + ' - EMI ' + escapeHtml(emi.emi_number) + '</strong><small>' + escapeHtml(emi.due_date || "-") + '</small></span><span>' + money(emi.amount) + "</span></div>";
        });
    }

    function renderFeeManagement() {
        const body = document.getElementById("feeDueTableBody");
        if (!body) return;
        const today = getTodayDateString();
        const search = getValue("feeDueSearchInput").toLowerCase();
        const filter = getValue("feeDueTypeFilter") || "all";
        const studentById = new Map(studentsCache.map(function (student) { return [String(getIdentifier(student)), student]; }));
        const rows = emisCache.map(function (emi) {
            const student = studentById.get(String(emi.student_id)) || {};
            const status = String(emi.status || "pending").toLowerCase();
            const overdue = status === "overdue" || (status !== "paid" && emi.due_date && String(emi.due_date).slice(0, 10) < today);
            const kind = overdue ? "overdue" : (status === "paid" ? "paid" : "pending");
            return { emi: emi, student: student, kind: kind };
        }).filter(function (row) {
            if (row.kind === "paid" || (filter !== "all" && row.kind !== filter)) return false;
            const text = [getIdentifier(row.student), row.student.name, row.student.mobile, row.student.course, row.emi.student_id].join(" ").toLowerCase();
            return !search || text.includes(search);
        }).sort(function (a, b) { return String(a.emi.due_date || "").localeCompare(String(b.emi.due_date || "")); });
        const overdueCount = rows.filter(function (row) { return row.kind === "overdue"; }).length;
        const pendingCount = rows.filter(function (row) { return row.kind === "pending"; }).length;
        setText("feeOverdueStudentCount", new Set(rows.filter(function (row) { return row.kind === "overdue"; }).map(function (row) { return row.emi.student_id; })).size);
        setText("feePendingEmiCount", pendingCount);
        setText("feeDueAmount", money(rows.reduce(function (sum, row) { return sum + toNumber(row.emi.amount); }, 0)));
        body.innerHTML = rows.length ? rows.map(function (row) { const student = row.student, phone = String(student.mobile || "").replace(/\D/g, "").slice(-10), message = encodeURIComponent("Namaste " + (student.name || "Student") + ", aapki EMI " + (row.emi.emi_number || "") + " ki fee " + money(row.emi.amount) + " due hai. Kripya academy se sampark karein."); return '<tr><td data-label="Student"><strong>' + escapeHtml(student.name || row.emi.student_id || "-") + '</strong><small>' + escapeHtml(getIdentifier(student) || row.emi.student_id || "") + '</small></td><td data-label="Mobile">' + escapeHtml(student.mobile || "-") + '</td><td data-label="Course">' + escapeHtml(student.course || "-") + '</td><td data-label="EMI">' + escapeHtml(row.emi.emi_number || "-") + '</td><td data-label="Due Date">' + escapeHtml(row.emi.due_date || "-") + '</td><td data-label="Amount">' + money(row.emi.amount) + '</td><td data-label="Status"><span class="status-badge ' + (row.kind === "overdue" ? "status-due" : "status-interested") + '">' + (row.kind === "overdue" ? "OVERDUE" : "PENDING") + '</span></td><td data-label="Contact">' + (phone ? '<a class="table-action-btn" href="https://wa.me/91' + escapeHtml(phone) + '?text=' + message + '" target="_blank" rel="noopener">WhatsApp</a><a class="table-action-btn" href="tel:' + escapeHtml(phone) + '">Call</a>' : "-") + '</td></tr>'; }).join("") : '<tr><td colspan="8" class="admin-empty">No due or pending EMI records found.</td></tr>';
    }

    async function loadFeeManagementRecords() {
        const body = document.getElementById("feeDueTableBody");
        if (body) body.innerHTML = '<tr><td colspan="8" class="admin-empty">Loading fee records...</td></tr>';
        try {
            const response = await apiFetch("/api/admin/emis?page=1&limit=200", { headers: { "Accept": "application/json" } });
            const payload = await response.json().catch(function () { return {}; });
            if (!response.ok || payload.success === false) throw new Error(payload.message || payload.error || "Could not load EMI records.");
            emisCache = Array.isArray(payload.rows) ? payload.rows : (Array.isArray(payload.data) ? payload.data : []);
            renderFeeManagement();
        } catch (error) {
            console.error("Fee management EMI loading failed", error);
            if (body) body.innerHTML = '<tr><td colspan="8" class="admin-empty admin-error">' + escapeHtml(error.message || "Could not load fee records.") + '</td></tr>';
            setPanelMessage(error.message || "Could not load fee records.", "error");
        }
    }

    function fillEditForm(student) {
        if (!student) {
            setPanelMessage("Student record not found.", "error");
            return;
        }
        const studentId = getIdentifier(student);
        const fees = getStudentFees(studentId);
        editStudentContextId = studentId;
        const form = document.getElementById("editStudentForm");
        if (form) {
            form.dataset.originalStudentId = studentId;
            form.dataset.editStudentContextId = studentId;
        }
        setValue("editStudentId", getIdentifier(student));
        setValue("editStudentName", student.name || "");
        setValue("editFatherName", student.father_name || "");
        setValue("editMobile", student.mobile || "");
        setValue("editAlternateMobile", student.alternate_mobile || "");
        setValue("editEmail", student.email || "");
        setValue("editStudentPassword", "");
        setValue("editStudentCourse", student.course || "");
        setAdditionalCourseOptions("editStudentAdditionalCourses", [], getStudentCourseId(student));
        getStudentEnrollmentIds(studentId).then(function (ids) { setAdditionalCourseOptions("editStudentAdditionalCourses", ids.filter(function (id) { return id !== getStudentCourseId(student); }), getStudentCourseId(student)); }).catch(function (error) { console.warn("Could not load additional courses", error); });
        setBatchSelectOptions("editBatch", getSelectedCourseIdFromStudentSelect("editStudentCourse"), "Select batch", false, getStudentBatchId(student), false);
        setValue("editAdmissionDate", student.admission_date || "");
        setValue("editCourseDuration", student.course_duration || "");
        setValue("editAccountStatus", student.account_status || "active");
        setValue("editFeesStatus", fees.status || student.fees_status || "pending");
        setValue("editTotalFee", fees.total_fee || "");
        setValue("editAdvanceFee", fees.admission_fee || fees.paid_amount || "");
        setValue("editRemainingFee", fees.remaining_fee || "");
        setValue("editDueDate", student.due_date || "");
        setValue("editAddress", student.address || "");
        setValue("editPaymentNote", student.payment_note || "");
        loadStudentFinanceForEdit(studentId);
    }

    function clearEditForm() {
        const form = document.getElementById("editStudentForm");
        if (form) {
            form.reset();
            delete form.dataset.originalStudentId;
            delete form.dataset.editStudentContextId;
        }
        editStudentContextId = "";
        setBatchSelectOptions("editBatch", "", "Select course first", false);
        setValue("editAccountStatus", "active");
        setValue("editFeesStatus", "pending");
        renderEditEmis("");
    }

    function renderEditEmisRows(studentId, rows) {
        const tbody = document.getElementById("editEmiTableBody");
        if (!tbody) {
            return;
        }
        if (!studentId) {
            tbody.innerHTML = '<tr><td colspan="6" class="admin-empty">Select a student to edit EMI schedule.</td></tr>';
            return;
        }
        tbody.innerHTML = rows.length ? rows.map(function (emi) {
            const emiId = String(emi.id || "");
            const key = escapeHtml(emiId || emi.emi_number);
            return [
                '<tr data-edit-emi-row data-emi-key="', key, '" data-emi-id="', escapeHtml(emiId), '" data-student-id="', escapeHtml(studentId), '">',
                '<td><input type="number" min="1" data-edit-emi-number value="', escapeHtml(emi.emi_number), '"></td>',
                '<td><input type="number" min="0" step="0.01" data-edit-emi-amount value="', escapeHtml(emi.amount), '"></td>',
                '<td><input type="date" data-edit-emi-due value="', escapeHtml(emi.due_date || ""), '"></td>',
                '<td><select data-edit-emi-status><option value="pending"', normalizeEmiStatus(emi.status) === "pending" ? " selected" : "", '>Pending</option><option value="paid"', normalizeEmiStatus(emi.status) === "paid" ? " selected" : "", '>Paid</option><option value="overdue"', normalizeEmiStatus(emi.status) === "overdue" ? " selected" : "", '>Overdue</option></select></td>',
                '<td><input type="date" data-edit-emi-paid value="', escapeHtml(emi.paid_date || ""), '"></td>',
                '<td><button type="button" class="table-action-btn danger-btn" data-delete-edit-emi="', key, '" data-delete-emi-student="', escapeHtml(studentId), '">Delete</button></td>',
                '</tr>'
            ].join("");
        }).join("") : '<tr><td colspan="6" class="admin-empty">No EMI records. Use Add EMI to create one.</td></tr>';
    }

    function renderEditEmis(studentId) {
        renderEditEmisRows(studentId, studentId ? getStudentEmis(studentId) : []);
    }

    async function loadStudentFinanceForEdit(studentId) {
        const tbody = document.getElementById("editEmiTableBody");
        if (tbody) tbody.innerHTML = '<tr><td colspan="6" class="admin-empty">Loading EMI records...</td></tr>';
        try {
            const results = await Promise.all([
                fetchAdminRows("/api/admin/fees", { student_id: studentId, page: 1, limit: 1 }),
                fetchAdminRows("/api/admin/emis", { student_id: studentId, page: 1, limit: 200 }),
                fetchAdminRows("/api/admin/payments", { student_id: studentId, page: 1, limit: 200 })
            ]);
            const fee = results[0][0] || {};
            const rows = results[1] || [];
            const payments = results[2] || [];
            feesCache = feesCache.filter(function (item) {
                return String(item.student_id || item.studentId || "") !== String(studentId);
            }).concat(fee.student_id ? [fee] : []);
            replaceStudentEmisInCache(studentId, rows);
            replaceStudentPaymentsInCache(studentId, payments);
            const upcoming = rows.filter(function (emi) { return normalizeEmiStatus(emi.status) !== "paid"; })[0];
            setValue("editFeesStatus", fee.status || getValue("editFeesStatus") || "pending");
            setValue("editTotalFee", fee.total_fee || "");
            setValue("editAdvanceFee", fee.admission_fee || fee.paid_amount || "");
            setValue("editRemainingFee", fee.remaining_fee || "");
            setValue("editDueDate", getValue("editDueDate") || (upcoming && upcoming.due_date) || "");
            renderEditEmisRows(studentId, rows);
        } catch (error) {
            if (tbody) tbody.innerHTML = '<tr><td colspan="6" class="admin-empty">' + escapeHtml(error.message || "Could not load EMI records.") + '</td></tr>';
        }
    }

    function getCurrentEditStudentId() {
        const form = document.getElementById("editStudentForm");
        return editStudentContextId || (form && (form.dataset.editStudentContextId || form.dataset.originalStudentId)) || "";
    }

    async function addEditEmi() {
        if (addEditEmiInFlight) {
            return;
        }
        const studentId = getCurrentEditStudentId();
        if (!studentId) {
            setPanelMessage("Select a student before adding EMI.", "error");
            return;
        }
        addEditEmiInFlight = true;
        const button = document.getElementById("addEditEmiBtn");
        if (button) button.disabled = true;
        try {
            const rows = await fetchAdminRows("/api/admin/emis", { student_id: studentId, page: 1, limit: 200 });
            const payload = {
                student_id: studentId,
                emi_number: rows.length ? Math.max.apply(null, rows.map(function (emi) { return Number(emi.emi_number || 0); })) + 1 : 1,
                amount: 0,
                due_date: getTodayDateString(),
                status: "pending",
                paid_date: null
            };
            const response = await apiFetch("/api/admin/emis", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Accept": "application/json"
                },
                body: JSON.stringify(payload)
            });
            const result = await response.json().catch(function () { return {}; });
            if (!response.ok || result.success === false || !result.emi || !result.emi.id) {
                throw new Error(result.message || result.error || "EMI insert was not confirmed.");
            }
            setPanelMessage("EMI added.", "success");
            await loadEmiPage(false);
            await loadStudentFinanceForEdit(studentId);
        } catch (error) {
            console.error("Add EMI failed", error);
            setPanelMessage(error.message || "Could not add EMI.", "error");
        } finally {
            addEditEmiInFlight = false;
            if (button) button.disabled = false;
        }
    }

    function getEditedEmiPayload(row) {
        const status = normalizeEmiStatus(row.querySelector("[data-edit-emi-status]").value);
        return {
            emi_number: Number(row.querySelector("[data-edit-emi-number]").value || 0),
            amount: toNumber(row.querySelector("[data-edit-emi-amount]").value),
            due_date: row.querySelector("[data-edit-emi-due]").value || null,
            status: status,
            paid_date: status === "paid" ? (row.querySelector("[data-edit-emi-paid]").value || getTodayDateString()) : (row.querySelector("[data-edit-emi-paid]").value || null)
        };
    }

    async function updateEditEmi(row) {
        const studentId = row.getAttribute("data-student-id");
        const emiId = row.getAttribute("data-emi-id") || "";
        const payload = getEditedEmiPayload(row);
        if (!studentId || !emiId) {
            setPanelMessage("This EMI record is missing its database id. Reload and try again.", "error");
            return;
        }
        payload.student_id = studentId;
        payload.emi_id = emiId;
        const response = await apiFetch("/api/admin/emis/" + encodeURIComponent(emiId), {
            method: "PATCH",
            headers: { "Content-Type": "application/json", "Accept": "application/json" },
            body: JSON.stringify(payload)
        });
        const result = await response.json().catch(function () { return {}; });
        if (!response.ok || result.success === false) {
            setPanelMessage(result.message || "Could not update EMI.", "error");
            return;
        }
        await syncStudentLock(studentId);
        setPanelMessage("EMI updated.", "success");
        await loadEmiPage(false);
        await loadStudentFinanceForEdit(studentId);
    }

    async function deleteEditEmi(studentId, emiKey) {
        if (!window.confirm("Delete this EMI record?")) {
            return;
        }
        if (!studentId || !emiKey) {
            setPanelMessage("This EMI record is missing its database id. Reload and try again.", "error");
            return;
        }
        const response = await apiFetch("/api/admin/emis/" + encodeURIComponent(emiKey), {
            method: "DELETE",
            headers: { "Content-Type": "application/json", "Accept": "application/json" },
            body: JSON.stringify({ student_id: studentId, emi_id: emiKey })
        });
        const result = await response.json().catch(function () { return {}; });
        if (!response.ok || result.success === false) {
            setPanelMessage(result.message || "Could not delete EMI.", "error");
            return;
        }
        await syncStudentLock(studentId);
        setPanelMessage("EMI deleted.", "success");
        await loadEmiPage(false);
        await loadStudentFinanceForEdit(studentId);
    }

    async function updateStudent(event) {
        event.preventDefault();
        clearPanelMessage();
        const form = document.getElementById("editStudentForm");
        const originalStudentId = (form && form.dataset.originalStudentId) || getValue("editStudentId");
        const studentId = getValue("editStudentId");
        if (!studentId || !getValue("editStudentName") || !getValue("editBatch") || !validateMobile(getValue("editMobile"), true) || !validateMobile(getValue("editAlternateMobile"), false)) {
            setPanelMessage("Student ID, name, batch, and valid mobile are required.", "error");
            return;
        }
        try {
            const client = window.VinayakAuth.getClient();
            const status = normalizeStatus(getValue("editAccountStatus"));
            const feesStatus = getValue("editFeesStatus") || (status === "active" ? "paid" : "due");
            const selectedBatch = getBatchById(getValue("editBatch"));
            const selectedCourseId = getSelectedCourseIdFromStudentSelect("editStudentCourse");
            const additionalCourseIds = getSelectedAdditionalCourseIds("editStudentAdditionalCourses").filter(function (id) { return id !== selectedCourseId; });
            const payload = {
                id: studentId,
                name: getValue("editStudentName"),
                father_name: getValue("editFatherName") || null,
                mobile: getValue("editMobile"),
                alternate_mobile: getValue("editAlternateMobile") || null,
                email: getValue("editEmail") || null,
                course: window.VinayakAuth.normalizeSingleCourse(getValue("editStudentCourse")),
                course_id: selectedCourseId || null,
                batch_id: getValue("editBatch") || null,
                batch: selectedBatch ? getBatchName(selectedBatch) : "",
                admission_date: getValue("editAdmissionDate") || null,
                course_duration: getValue("editCourseDuration") || null,
                account_status: status,
                fees_status: feesStatus === "paid" ? "paid" : "due",
                due_date: getValue("editDueDate") || null,
                address: getValue("editAddress") || null,
                payment_note: getValue("editPaymentNote") || null
            };
            if (getValue("editStudentPassword")) {
                payload.password = await hashPasswordForStorage(getValue("editStudentPassword"));
                payload.failed_attempts = 0;
                payload.locked_until = null;
                payload.last_failed_login = null;
            }
            const { error } = await client
                .from(window.VinayakAuth.getStudentsTableName())
                .update(payload)
                .eq(window.VinayakAuth.getStudentIdentifierColumn(), originalStudentId);
            if (error) {
                throw error;
            }
            await saveStudentEnrollments(client, studentId, selectedCourseId, additionalCourseIds);
            if (studentId !== originalStudentId) {
                const feeIdResult = await client.from("student_fees").update({ student_id: studentId }).eq("student_id", originalStudentId);
                if (feeIdResult.error) throw feeIdResult.error;
                const emiIdResult = await client.from("emis").update({ student_id: studentId }).eq("student_id", originalStudentId);
                if (emiIdResult.error) throw emiIdResult.error;
                const paymentIdResult = await client.from("payments").update({ student_id: studentId }).eq("student_id", originalStudentId);
                if (paymentIdResult.error) console.warn("Payment student ID sync skipped", paymentIdResult.error);
            }
            const feePayload = {
                student_id: studentId,
                total_fee: toNumber(getValue("editTotalFee")),
                admission_fee: toNumber(getValue("editAdvanceFee")),
                paid_amount: toNumber(getValue("editAdvanceFee")),
                remaining_fee: toNumber(getValue("editRemainingFee")),
                status: feesStatus
            };
            const existingFee = getStudentFees(originalStudentId) || getStudentFees(studentId);
            const feeResult = existingFee.student_id
                ? await client.from("student_fees").update(feePayload).eq("student_id", studentId)
                : await client.from("student_fees").insert([feePayload]);
            if (feeResult.error) {
                throw feeResult.error;
            }
            if (form) {
                form.dataset.originalStudentId = studentId;
                form.dataset.editStudentContextId = studentId;
            }
            editStudentContextId = studentId;
            setPanelMessage("Student details updated.", "success");
            await refreshAll();
            await loadStudentFinanceForEdit(studentId);
        } catch (error) {
            console.error("Student update failed", error);
            setPanelMessage(error.message || "Could not update student.", "error");
        }
    }

    async function disableStudent(studentId) {
        if (!window.confirm("Disable this student account?")) {
            return;
        }
        const { error } = await window.VinayakAuth.getClient()
            .from(window.VinayakAuth.getStudentsTableName())
            .update({ account_status: "disabled", fees_status: "due", payment_note: "Account disabled by admin" })
            .eq(window.VinayakAuth.getStudentIdentifierColumn(), studentId);
        if (error) {
            setPanelMessage(error.message || "Could not disable student.", "error");
            return;
        }
        setPanelMessage("Student disabled.", "success");
        await refreshAll();
    }

    async function deleteStudent(event) {
        event.preventDefault();
        clearPanelMessage();
        const studentId = getValue("deleteStudentId");
        if (!studentId || !window.confirm("Archive this student account? Fee, EMI, payment and attendance history will be preserved.")) {
            return;
        }
        try {
            const client = window.VinayakAuth.getClient();
            const { error } = await client
                .from(window.VinayakAuth.getStudentsTableName())
                .update({
                    account_status: "disabled",
                    payment_note: "Account archived by admin. Historical fee, EMI, payment and attendance records preserved."
                })
                .eq(window.VinayakAuth.getStudentIdentifierColumn(), studentId);
            if (error) {
                throw error;
            }
            document.getElementById("deleteStudentForm").reset();
            clearEditForm();
            setPanelMessage("Student archived. Related ERP history was preserved.", "success");
            await refreshAll();
        } catch (error) {
            console.error("Archive student failed", error);
            setPanelMessage(error.message || "Could not archive student.", "error");
        }
    }

    async function renderProfile(studentId) {
        const student = getStudentById(studentId);
        if (!student) {
            return;
        }
        const feesRows = await fetchAdminRows("/api/admin/fees", { student_id: studentId, page: 1, limit: 1 });
        const emiRows = await fetchAdminRows("/api/admin/emis", { student_id: studentId, page: 1, limit: 60 });
        const paymentRows = await fetchAdminRows("/api/admin/payments", { student_id: studentId, page: 1, limit: 25 });
        const fees = feesRows[0] || {};
        const emis = emiRows || [];
        const payments = paymentRows || [];
        const overdue = emis.filter(function (emi) { return normalizeEmiStatus(emi.status) === "overdue"; });
        const upcoming = emis.filter(function (emi) { return normalizeEmiStatus(emi.status) !== "paid"; })[0];
        const profile = document.getElementById("studentProfileCard");
        const body = document.getElementById("studentProfileBody");
        body.innerHTML = [
            profileBlock("Personal Details", [["Student ID", studentId], ["Name", student.name], ["Father Name", student.father_name], ["Mobile", student.mobile], ["Alternate Mobile", student.alternate_mobile], ["Email", student.email], ["Address", student.address]]),
            profileBlock("Course", [["Course", student.course], ["Batch", getStudentBatchName(student)], ["Admission Date", student.admission_date], ["Duration", student.course_duration]]),
            profileBlock("Fee Summary", [["Total Fee", money(fees.total_fee)], ["Admission Fee", money(fees.admission_fee)], ["Remaining Fee", money(fees.remaining_fee)], ["Payment Status", fees.status || student.fees_status]]),
            profileBlock("EMI Summary", [["Total EMIs", emis.length], ["Upcoming EMI", upcoming ? "EMI " + upcoming.emi_number + " - " + money(upcoming.amount) + " due " + upcoming.due_date : "-"], ["Overdue EMI", overdue.length], ["Account Status", student.account_status]]),
            profileBlock("Payment History", payments.length ? payments.slice(0, 6).map(function (payment) {
                return [payment.payment_date || payment.created_at || "Payment", money(payment.amount || payment.paid_amount || payment.payment_amount) + " - " + (payment.status || payment.mode || "recorded")];
            }) : [["Payments", "No payment records found"]])
        ].join("");
        profile.hidden = false;
        profile.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    function profileBlock(title, rows) {
        return '<article class="profile-panel"><h4>' + escapeHtml(title) + "</h4>" + rows.map(function (row) {
            return "<p><strong>" + escapeHtml(row[0]) + "</strong><span>" + escapeHtml(row[1] == null || row[1] === "" ? "-" : row[1]) + "</span></p>";
        }).join("") + "</article>";
    }

    function renderEmis() {
        const tbody = document.getElementById("emiTableBody");
        if (!tbody) {
            return;
        }
        tbody.innerHTML = emisCache.length ? emisCache.map(function (emi) {
            const status = normalizeEmiStatus(emi.status);
            return [
                "<tr><td>", escapeHtml(emi.student_id), "</td><td>", escapeHtml(emi.emi_number), "</td><td>", money(emi.amount), "</td><td>",
                escapeHtml(emi.due_date || "-"), '</td><td><span class="status-badge ', status === "paid" ? "status-paid" : "status-due", '">', escapeHtml(status),
                "</span></td><td>", escapeHtml(emi.paid_date || "-"), "</td><td>",
                status === "paid" ? "-" : '<button type="button" class="table-action-btn" data-pay-emi="' + escapeHtml(emi.id || emi.emi_number) + '" data-pay-student="' + escapeHtml(emi.student_id) + '">Mark Paid</button>',
                "</td></tr>"
            ].join("");
        }).join("") : '<tr><td colspan="7" class="admin-empty">No EMI records.</td></tr>';
        renderServerPagination("emiPagination", "emi");
    }

    async function loadEmiPage(resetPage) {
        if (resetPage !== false) paginationState.emi = 1;
        emisCache = await fetchAdminPage("/api/admin/emis", "emi", {
            search: getValue("emiSearchInput")
        });
        renderEmis();
    }

    async function markEmiPaid(studentId, emiKey) {
        const emi = emisCache.find(function (item) {
            return String(item.student_id) === String(studentId) && (String(item.id || "") === String(emiKey) || String(item.emi_number) === String(emiKey));
        });
        if (!emi) {
            return;
        }
        if (!emi.id) {
            setPanelMessage("This EMI record is missing its database id. Reload and try again.", "error");
            return;
        }
        const response = await apiFetch("/api/admin/emis/" + encodeURIComponent(emi.id), {
            method: "PATCH",
            headers: { "Content-Type": "application/json", "Accept": "application/json" },
            body: JSON.stringify({
                student_id: studentId,
                emi_id: emi.id,
                emi_number: emi.emi_number,
                amount: emi.amount,
                due_date: emi.due_date || null,
                status: "paid",
                paid_date: getTodayDateString()
            })
        });
        const result = await response.json().catch(function () { return {}; });
        if (!response.ok || result.success === false) {
            setPanelMessage(result.message || "Could not update EMI.", "error");
            return;
        }
        emi.status = "paid";
        emi.paid_date = getTodayDateString();
        await syncStudentLock(studentId);
        setPanelMessage("EMI marked as paid.", "success");
        await refreshAll();
    }

    async function syncStudentLock(studentId) {
        let emis = getStudentEmis(studentId);
        try {
            emis = await fetchAdminRows("/api/admin/emis", { student_id: studentId, page: 1, limit: 200 });
            replaceStudentEmisInCache(studentId, emis);
        } catch (error) {
            console.warn("Could not reload EMI rows before student lock sync", error);
        }
        const hasOverdue = emis.some(function (emi) {
            const dueDate = String(emi.due_date || "").slice(0, 10);
            return normalizeEmiStatus(emi.status) === "overdue" ||
                (normalizeEmiStatus(emi.status) !== "paid" && dueDate && dueDate < getTodayDateString());
        });
        const overdueUpdates = emis.filter(function (emi) {
            const dueDate = String(emi.due_date || "").slice(0, 10);
            return emi.id && normalizeEmiStatus(emi.status) !== "paid" && normalizeEmiStatus(emi.status) !== "overdue" && dueDate && dueDate < getTodayDateString();
        });
        if (overdueUpdates.length) {
            await Promise.all(overdueUpdates.map(function (emi) {
                return window.VinayakAuth.getClient().from("emis").update({ status: "overdue" }).eq("id", emi.id);
            }));
        }
        await window.VinayakAuth.getClient()
            .from(window.VinayakAuth.getStudentsTableName())
            .update({ account_status: hasOverdue ? "blocked" : "active", fees_status: hasOverdue ? "due" : "paid" })
            .eq(window.VinayakAuth.getStudentIdentifierColumn(), studentId);
    }

    function getCourseNames() {
        const names = coursesCache.map(function (course) {
            return course.name || course.course || course.course_name || course.code || course.id;
        }).filter(Boolean);
        return names.length ? names : COURSES;
    }

    function getBatchNames() {
        const fromTable = batchesCache.map(function (batch) {
            return batch.name || batch.batch || batch[DB.batches.name] || batch.id;
        }).filter(Boolean);
        if (fromTable.length) {
            return fromTable;
        }
        return studentsCache.map(function (student) {
            return student.batch;
        }).filter(Boolean);
    }

    function findBatchByCourseAndName(courseName, batchName) {
        const courseId = getCourseIdByName(courseName);
        const normalizedBatch = normalizeKey(batchName);
        return batchesCache.find(function (batch) {
            return String(batch[DB.batches.courseId] || "") === String(courseId || "") && normalizeKey(getBatchName(batch)) === normalizedBatch;
        });
    }

    function parseCsv(text) {
        const rows = [];
        let row = [];
        let cell = "";
        let quoted = false;
        for (let index = 0; index < text.length; index += 1) {
            const char = text[index];
            const next = text[index + 1];
            if (char === '"' && quoted && next === '"') {
                cell += '"';
                index += 1;
            } else if (char === '"') {
                quoted = !quoted;
            } else if (char === "," && !quoted) {
                row.push(cell);
                cell = "";
            } else if ((char === "\n" || char === "\r") && !quoted) {
                if (char === "\r" && next === "\n") {
                    index += 1;
                }
                row.push(cell);
                if (row.some(function (value) { return String(value).trim(); })) {
                    rows.push(row);
                }
                row = [];
                cell = "";
            } else {
                cell += char;
            }
        }
        row.push(cell);
        if (row.some(function (value) { return String(value).trim(); })) {
            rows.push(row);
        }
        return rows;
    }

    function rowsToObjects(rows) {
        const headers = (rows[0] || []).map(function (header) {
            return String(header || "").trim();
        });
        return rows.slice(1).map(function (row, index) {
            const record = { __rowNumber: index + 2 };
            headers.forEach(function (header, columnIndex) {
                record[header] = row[columnIndex] == null ? "" : row[columnIndex];
            });
            return record;
        }).filter(function (record) {
            return BULK_COLUMNS.some(function (column) {
                return String(record[column] || "").trim();
            });
        });
    }

    function readImportFile(file) {
        return new Promise(function (resolve, reject) {
            const reader = new FileReader();
            reader.onerror = function () {
                reject(new Error("Could not read import file."));
            };
            reader.onload = function (event) {
                try {
                    const name = file.name.toLowerCase();
                    if (name.endsWith(".csv")) {
                        resolve(rowsToObjects(parseCsv(String(event.target.result || ""))));
                        return;
                    }
                    if (!window.XLSX) {
                        reject(new Error("Excel parser did not load. Refresh and try again, or upload CSV."));
                        return;
                    }
                    const workbook = window.XLSX.read(event.target.result, { type: "array" });
                    const sheet = workbook.Sheets[workbook.SheetNames[0]];
                    resolve(window.XLSX.utils.sheet_to_json(sheet, { defval: "" }).map(function (row, index) {
                        row.__rowNumber = index + 2;
                        return row;
                    }));
                } catch (error) {
                    reject(error);
                }
            };
            if (file.name.toLowerCase().endsWith(".csv")) {
                reader.readAsText(file);
            } else {
                reader.readAsArrayBuffer(file);
            }
        });
    }

    function getBulkValue(row, column) {
        return String(row[column] == null ? "" : row[column]).trim();
    }

    function normalizeImportDate(value) {
        if (!value) {
            return "";
        }
        if (typeof value === "number" && window.XLSX && window.XLSX.SSF) {
            const parsed = window.XLSX.SSF.parse_date_code(value);
            if (parsed) {
                return parsed.y + "-" + String(parsed.m).padStart(2, "0") + "-" + String(parsed.d).padStart(2, "0");
            }
        }
        return window.VinayakAuth.normalizeDateValue(value);
    }

    function buildBulkEmis(row) {
        const remaining = toNumber(getBulkValue(row, "Remaining Fee"));
        const count = Math.floor(toNumber(getBulkValue(row, "Number of EMI")));
        const firstDueDate = normalizeImportDate(getBulkValue(row, "First EMI Due Date"));
        if (remaining <= 0) {
            return [];
        }
        if (!count || count < 1 || !firstDueDate) {
            throw new Error("Valid EMI count and first EMI due date are required.");
        }
        const baseAmount = Math.floor((remaining / count) * 100) / 100;
        let allocated = 0;
        return Array.from({ length: count }, function (_, index) {
            const amount = index === count - 1 ? Number((remaining - allocated).toFixed(2)) : baseAmount;
            allocated += amount;
            return { emi_number: index + 1, amount: amount, due_date: addMonths(firstDueDate, index), status: "pending" };
        });
    }

    function validateBulkRows(rawRows) {
        const existingIds = studentsCache.map(function (student) { return normalizeKey(getIdentifier(student)); });
        const existingMobiles = studentsCache.map(function (student) { return normalizeKey(student.mobile); }).filter(Boolean);
        const seenIds = [];
        const seenMobiles = [];
        const courseNames = getCourseNames().map(normalizeKey);

        bulkRows = rawRows.map(function (row) {
            const id = getBulkValue(row, "Student ID");
            const mobile = getBulkValue(row, "Mobile");
            const course = getBulkValue(row, "Course").toUpperCase();
            const batch = getBulkValue(row, "Batch");
            const totalFee = toNumber(getBulkValue(row, "Total Fee"));
            const advanceFee = toNumber(getBulkValue(row, "Advance Fee"));
            const remainingFee = toNumber(getBulkValue(row, "Remaining Fee"));
            const errors = [];

            if (!id || !getBulkValue(row, "Password") || !getBulkValue(row, "Student Name") || !mobile || !course || !batch) errors.push("Missing required fields");
            if (!validateMobile(mobile, true)) errors.push("Invalid mobile");
            if (existingIds.includes(normalizeKey(id)) || seenIds.includes(normalizeKey(id))) errors.push("Duplicate Student ID");
            if (existingMobiles.includes(normalizeKey(mobile)) || seenMobiles.includes(normalizeKey(mobile))) errors.push("Duplicate Mobile");
            if (!courseNames.includes(normalizeKey(course))) errors.push("Course does not exist");
            if (!findBatchByCourseAndName(course, batch)) errors.push("Batch does not exist for selected course");
            if (totalFee <= 0 || advanceFee < 0 || remainingFee < 0 || Math.abs(totalFee - advanceFee - remainingFee) > 0.01) errors.push("Invalid fee values");
            try { buildBulkEmis(row); } catch (error) { errors.push(error.message); }

            seenIds.push(normalizeKey(id));
            seenMobiles.push(normalizeKey(mobile));
            return { row: row, status: errors.length ? (errors.join(" ").includes("Duplicate") ? "duplicate" : "invalid") : "valid", errors: errors };
        });
        renderBulkRows();
    }

    function renderBulkRows() {
        const tbody = document.getElementById("bulkImportTableBody");
        if (!tbody) return;
        const query = getValue("bulkSearchInput").toLowerCase();
        const rows = bulkRows.filter(function (item) {
            return !query || [getBulkValue(item.row, "Student ID"), getBulkValue(item.row, "Student Name"), getBulkValue(item.row, "Mobile"), item.status, item.errors.join(" ")].some(function (value) {
                return String(value || "").toLowerCase().includes(query);
            });
        });
        const pageData = paginateRows(rows, "bulk");
        tbody.innerHTML = pageData.rows.length ? pageData.rows.map(function (item) {
            const row = item.row;
            return "<tr><td>" + escapeHtml(row.__rowNumber) + "</td><td>" + escapeHtml(getBulkValue(row, "Student ID")) + "</td><td>" + escapeHtml(getBulkValue(row, "Student Name")) + "</td><td>" + escapeHtml(getBulkValue(row, "Mobile")) + "</td><td>" + escapeHtml(getBulkValue(row, "Course")) + "</td><td>" + escapeHtml(getBulkValue(row, "Batch")) + '</td><td><span class="status-badge ' + (item.status === "valid" ? "status-paid" : "status-due") + '">' + escapeHtml(item.status) + "</span></td><td>" + escapeHtml(item.errors.join("; ") || "Ready") + "</td></tr>";
        }).join("") : '<tr><td colspan="8" class="admin-empty">No import rows loaded.</td></tr>';
        renderPagination("bulkPagination", "bulk", pageData.page, pageData.totalPages, pageData.totalItems);
        setText("bulkValidCount", bulkRows.filter(function (item) { return item.status === "valid"; }).length);
        setText("bulkDuplicateCount", bulkRows.filter(function (item) { return item.status === "duplicate"; }).length);
        setText("bulkInvalidCount", bulkRows.filter(function (item) { return item.status === "invalid"; }).length);
        setText("bulkFailedCount", bulkRows.filter(function (item) { return item.status === "failed"; }).length);
        document.getElementById("importStudentsBtn").disabled = !bulkRows.some(function (item) { return item.status === "valid"; });
    }

    async function validateBulkImport() {
        clearPanelMessage();
        const file = document.getElementById("bulkImportFile").files[0];
        if (!file) {
            setPanelMessage("Choose a CSV or Excel file first.", "error");
            return;
        }
        try {
            const rows = await readImportFile(file);
            validateBulkRows(rows);
            setPanelMessage("Import file validated. Review the summary before importing.", "success");
        } catch (error) {
            console.error("Bulk validation failed", error);
            setPanelMessage(error.message || "Could not validate import file.", "error");
        }
    }

    function buildBulkPayload(item) {
        const row = item.row;
        const id = getBulkValue(row, "Student ID");
        const course = getBulkValue(row, "Course").toUpperCase();
        const batch = findBatchByCourseAndName(course, getBulkValue(row, "Batch"));
        const remainingFee = toNumber(getBulkValue(row, "Remaining Fee"));
        const emis = buildBulkEmis(row);
        return {
            student: {
                id: id,
                password: getBulkValue(row, "Password"),
                name: getBulkValue(row, "Student Name"),
                father_name: getBulkValue(row, "Father Name"),
                mobile: getBulkValue(row, "Mobile"),
                alternate_mobile: getBulkValue(row, "Alternate Mobile") || null,
                email: getBulkValue(row, "Email") || null,
                address: getBulkValue(row, "Address"),
                course: course,
                course_id: getCourseIdByName(course) || null,
                batch_id: batch ? getBatchId(batch) : null,
                batch: batch ? getBatchName(batch) : getBulkValue(row, "Batch"),
                admission_date: normalizeImportDate(getBulkValue(row, "Admission Date")),
                course_duration: getBulkValue(row, "Course Duration"),
                account_status: "active",
                fees_status: "paid",
                due_date: emis.length ? emis[0].due_date : null,
                payment_note: remainingFee > 0 ? "Bulk EMI schedule created" : "Fee paid in full"
            },
            fee: {
                student_id: id,
                total_fee: toNumber(getBulkValue(row, "Total Fee")),
                admission_fee: toNumber(getBulkValue(row, "Advance Fee")),
                remaining_fee: remainingFee,
                paid_amount: toNumber(getBulkValue(row, "Advance Fee")),
                status: remainingFee > 0 ? "pending" : "paid"
            },
            emis: emis.map(function (emi) {
                return Object.assign({}, emi, { student_id: id, paid_date: null });
            })
        };
    }

    async function importBulkStudents() {
        clearPanelMessage();
        const validRows = bulkRows.filter(function (item) { return item.status === "valid"; });
        if (!validRows.length) {
            setPanelMessage("No valid rows available for import.", "error");
            return;
        }
        const client = window.VinayakAuth.getClient();
        let imported = 0;
        let failed = 0;
        for (const item of validRows) {
            try {
                const payload = buildBulkPayload(item);
                payload.student.password = await hashPasswordForStorage(payload.student.password);
                const studentResult = await client.from(window.VinayakAuth.getStudentsTableName()).insert([payload.student]);
                if (studentResult.error) throw studentResult.error;
                const feeResult = await client.from("student_fees").insert([payload.fee]);
                if (feeResult.error) throw feeResult.error;
                if (payload.emis.length) {
                    const emiResult = await client.from("emis").insert(payload.emis);
                    if (emiResult.error) throw emiResult.error;
                }
                item.status = "imported";
                item.errors = ["Imported successfully"];
                imported += 1;
            } catch (error) {
                console.error("Bulk row import failed", item, error);
                item.status = "failed";
                item.errors = [error.message || "Import failed"];
                failed += 1;
            }
        }
        setText("bulkFailedCount", failed);
        renderBulkRows();
        await refreshAll();
        setPanelMessage("Bulk import complete. Imported: " + imported + ". Failed: " + failed + ".", failed ? "error" : "success");
    }

    function downloadBlob(filename, content, type) {
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([content], { type: type }));
        link.download = filename;
        link.click();
        URL.revokeObjectURL(link.href);
    }

    function toCsv(rows) {
        return rows.map(function (row) {
            return row.map(function (cell) {
                return '"' + String(cell == null ? "" : cell).replace(/"/g, '""') + '"';
            }).join(",");
        }).join("\n");
    }

    function downloadSampleCsv() {
        downloadBlob("student-import-template.csv", toCsv([BULK_COLUMNS]), "text/csv;charset=utf-8");
    }

    function downloadSampleExcel() {
        if (!window.XLSX) {
            downloadSampleCsv();
            return;
        }
        const worksheet = window.XLSX.utils.aoa_to_sheet([BULK_COLUMNS]);
        const workbook = window.XLSX.utils.book_new();
        window.XLSX.utils.book_append_sheet(workbook, worksheet, "Students");
        window.XLSX.writeFile(workbook, "student-import-template.xlsx");
    }

    function getExportRows() {
        return [BULK_COLUMNS.slice(0, 15)].concat(studentsCache.map(function (student) {
            const fee = getStudentFees(getIdentifier(student));
            return [getIdentifier(student), "", student.name, student.father_name, student.mobile, student.alternate_mobile, student.email, student.address, student.course, student.batch, student.admission_date, student.course_duration, fee.total_fee, fee.admission_fee, fee.remaining_fee];
        }));
    }

    function exportStudentsCsv() {
        downloadBlob("students-export.csv", toCsv(getExportRows()), "text/csv;charset=utf-8");
    }

    function exportStudentsExcel() {
        if (!window.XLSX) {
            exportStudentsCsv();
            return;
        }
        const worksheet = window.XLSX.utils.aoa_to_sheet(getExportRows());
        const workbook = window.XLSX.utils.book_new();
        window.XLSX.utils.book_append_sheet(workbook, worksheet, "Students");
        window.XLSX.writeFile(workbook, "students-export.xlsx");
    }

    function validatePdfFile(file) {
        if (!file) {
            throw new Error("Choose a PDF file.");
        }
        if (file.size > MAX_PDF_SIZE) {
            throw new Error("PDF must be 200 MB or smaller.");
        }
        if (file.type && file.type !== "application/pdf") {
            throw new Error("Only PDF files are allowed.");
        }
        if (!/\.pdf$/i.test(file.name || "") && file.type !== "application/pdf") {
            throw new Error("Only PDF files are allowed.");
        }
    }

    async function uploadMaterialToBackend(file, title, subject, courseIds, noteId, options) {
        const settings = options || {};
        const formData = new FormData();
        formData.append("file", file);
        formData.append("title", title);
        formData.append("subject", subject);
        formData.append("chapter", settings.chapter || "");
        formData.append("uploaded_by", settings.uploadedBy || "admin");
        formData.append("course_id", courseIds[0] || "");
        formData.append("course_ids", JSON.stringify(courseIds));
        formData.append("original_filename", file.name || title || "material.pdf");
        if (noteId) formData.append("note_id", noteId);

        return new Promise(function (resolve, reject) {
            const xhr = new XMLHttpRequest();
            const url = apiUrl("/api/upload-material");
            xhr.open("POST", url);
            const authHeaders = applyAdminAuthHeaders({});
            Object.keys(authHeaders).forEach(function (name) {
                if (authHeaders[name]) xhr.setRequestHeader(name, authHeaders[name]);
            });
            if (settings.uploadId) {
                activeMaterialUploads[settings.uploadId] = xhr;
            }
            xhr.upload.onprogress = function (event) {
                if (event.lengthComputable && typeof settings.onProgress === "function") {
                    settings.onProgress(Math.round((event.loaded / event.total) * 100));
                }
            };
            xhr.onload = function () {
                if (settings.uploadId) delete activeMaterialUploads[settings.uploadId];
                let result = {};
                try {
                    result = xhr.responseText ? JSON.parse(xhr.responseText) : {};
                } catch (error) {
                    result = {
                        message: "R2 upload endpoint returned non-JSON response.",
                        rawBody: xhr.responseText
                    };
                }
                if (xhr.status < 200 || xhr.status >= 300 || !result.success) {
                    console.error("Study material backend upload returned an error", result);
                    const detailLines = [
                        result.message || result.error || "Study material upload failed.",
                        "HTTP Status: " + xhr.status,
                        result.code ? "Code: " + result.code : "",
                        result.status ? "Status: " + result.status : "",
                        result.stack ? "Stack: " + result.stack : "",
                        result.rawBody ? "Raw Response: " + result.rawBody : ""
                    ].filter(Boolean);
                    reject(new Error(detailLines.join("\n")));
                    return;
                }
                resolve(result);
            };
            xhr.onerror = function () {
                if (settings.uploadId) delete activeMaterialUploads[settings.uploadId];
                reject(new Error("Network error while uploading PDF to R2."));
            };
            xhr.onabort = function () {
                if (settings.uploadId) delete activeMaterialUploads[settings.uploadId];
                reject(new Error("Upload cancelled."));
            };
            xhr.send(formData);
        });
    }

    async function deletePdfFromR2(key) {
        if (!key) return;
        const response = await apiFetch("/api/r2/delete", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ key: key })
        });
        const result = await response.json().catch(function () { return {}; });
        if (!response.ok || !result.success) {
            throw new Error(result.error || "Could not delete PDF from Cloudflare R2.");
        }
    }

    async function getR2SignedUrl(key) {
        const response = await apiFetch("/api/r2/sign?key=" + encodeURIComponent(key), {
            method: "GET"
        });
        const result = await response.json().catch(function () { return {}; });
        if (!response.ok || !result.success || !result.signedUrl) {
            throw new Error(result.error || "Could not create a secure R2 PDF link.");
        }
        return result.signedUrl;
    }

    function setMaterialProgress(percent) {
        const bar = document.getElementById("materialUploadProgress");
        if (!bar) return;
        const shell = document.getElementById("materialUploadStatus");
        if (shell) shell.hidden = false;
        const fill = bar.querySelector("span");
        if (fill) fill.style.width = Math.max(0, Math.min(100, percent)) + "%";
        if (percent >= 100) {
            window.setTimeout(function () { if (fill) fill.style.width = "0%"; }, 900);
        }
    }

    function getMaterialKey(note) {
        return String((note && (note.r2_key || note.file_path)) || "");
    }

    function getMaterialChapter(note) {
        return String((note && note.chapter) || "");
    }

    function getMaterialUploadDate(note) {
        return String((note && (note.uploaded_at || note.created_at)) || "");
    }

    function getMaterialSize(note) {
        const size = Number(note && note.file_size || 0);
        if (!Number.isFinite(size) || size <= 0) return "-";
        if (size >= 1024 * 1024) return (size / (1024 * 1024)).toFixed(1) + " MB";
        return Math.max(1, Math.round(size / 1024)) + " KB";
    }

    function getMaterialTitleFromFile(file) {
        return String(file && file.name || "Study Material").replace(/\.[^/.]+$/, "");
    }

    function setMaterialUploadStatus(text) {
        const status = document.getElementById("materialUploadStatusText");
        if (status) status.textContent = text;
    }

    function updateMaterialUploadCounts() {
        const count = document.getElementById("materialUploadCountText");
        if (!count) return;
        const completed = materialUploadQueue.filter(function (item) { return item.status === "completed"; }).length;
        const failed = materialUploadQueue.filter(function (item) { return item.status === "failed"; }).length;
        count.textContent = completed + " completed / " + failed + " failed / " + materialUploadQueue.length + " total";
        const retry = document.getElementById("retryFailedMaterialBtn");
        if (retry) retry.hidden = failed <= 0;
    }

    function renderMaterialUploadQueue() {
        const target = document.getElementById("materialUploadQueue");
        if (!target) return;
        target.hidden = !materialUploadQueue.length;
        const previewRows = materialUploadQueue.slice(0, 120);
        target.innerHTML = [
            '<div class="material-queue-head"><strong>Upload Queue</strong><span>', materialUploadQueue.length, ' PDF(s)</span></div>',
            '<div class="material-queue-list">',
            previewRows.map(function (item) {
                return '<div class="material-queue-row ' + escapeHtml(item.status || "waiting") + '"><span>' + escapeHtml(item.file.name) + '</span><small>' + escapeHtml(item.status || "waiting") + (item.progress ? " " + item.progress + "%" : "") + (item.error ? " - " + item.error : "") + '</small></div>';
            }).join(""),
            materialUploadQueue.length > previewRows.length ? '<div class="material-queue-row"><span>+' + (materialUploadQueue.length - previewRows.length) + ' more files queued</span><small>They will upload in order.</small></div>' : "",
            "</div>"
        ].join("");
        updateMaterialUploadCounts();
    }

    function cancelMaterialUploads() {
        materialUploadCancelled = true;
        Object.keys(activeMaterialUploads).forEach(function (id) {
            try {
                activeMaterialUploads[id].abort();
            } catch (error) {
                console.warn("Material upload abort failed", error);
            }
            delete activeMaterialUploads[id];
        });
        materialUploadQueue.forEach(function (item) {
            if (item.status === "waiting" || item.status === "uploading") {
                item.status = "failed";
                item.error = "Upload cancelled.";
            }
        });
        setMaterialUploadStatus("Upload cancelled");
        renderMaterialUploadQueue();
    }

    function addMaterialFiles(files) {
        const seen = {};
        const pdfs = Array.from(files || []).filter(function (file) {
            return file && (/\.pdf$/i.test(file.name || "") || file.type === "application/pdf");
        }).filter(function (file) {
            const key = [file.name, file.size, file.lastModified].join("|");
            if (seen[key]) return false;
            seen[key] = true;
            return true;
        });
        materialUploadQueue = pdfs.map(function (file, index) {
            return {
                id: Date.now() + "-" + index + "-" + Math.random().toString(16).slice(2),
                file: file,
                status: "waiting",
                progress: 0,
                error: ""
            };
        });
        renderMaterialUploadQueue();
        if (!pdfs.length && files && files.length) {
            setPanelMessage("Only PDF files can be uploaded.", "error");
        }
    }

    function getFilteredNotes() {
        const query = getValue("materialSearchInput").toLowerCase();
        const course = getValue("materialCourseFilter");
        const subject = getValue("materialSubjectFilter");
        const uploadDate = getValue("materialDateFilter");
        return notesCache.filter(function (note) {
            const courseIds = getNoteCourseIds(note);
            const courseLabel = getNoteCourseLabels(note);
            const matchesQuery = !query || [note.title, note.original_filename, note.subject, getMaterialChapter(note), note.course_id, courseLabel].join(" ").toLowerCase().includes(query);
            const matchesCourse = !course || course === "all" || courseIds.includes(String(course));
            const matchesSubject = !subject || subject === "all" || String(note.subject || "General") === subject;
            const matchesDate = !uploadDate || getMaterialUploadDate(note).slice(0, 10) === uploadDate;
            return matchesQuery && matchesCourse && matchesSubject && matchesDate;
        });
    }

    function updateCourseControls(errorText) {
        bindCoursePickers();
        const options = getCourseOptions();
        const nameOptions = options.map(function (course) {
            return { value: course.name, label: course.name };
        });
        const uuidOptions = options.map(function (course) {
            return { value: course.id, label: course.name };
        });
        const emptyText = errorText || "No courses available";

        setSelectOptions("newStudentCourse", nameOptions, "Select course", emptyText);
        setSelectOptions("editStudentCourse", nameOptions, "Select course", emptyText);
        setAdditionalCourseOptions("newStudentAdditionalCourses", [], "");
        setAdditionalCourseOptions("editStudentAdditionalCourses", [], "");
        setFilterOptions("studentCourseFilter", nameOptions, "All");
        setFilterOptions("enquiryCourseFilter", nameOptions, "All Courses");
        setFilterOptions("approvedStudentCourseFilter", nameOptions, "All Courses");
        setFilterOptions("dashboardCourseFilter", nameOptions, "All Courses");
        setSelectOptions("batchCourseInput", uuidOptions, "Select course", emptyText);
        setFilterOptions("batchCourseFilter", uuidOptions, "All Courses");
        setFilterOptions("reportCourseFilter", uuidOptions, "All Courses");
        setBatchSelectOptions("newBatch", getSelectedCourseIdFromStudentSelect("newStudentCourse"), "Select batch", false);
        setBatchSelectOptions("editBatch", getSelectedCourseIdFromStudentSelect("editStudentCourse"), "Select batch", false, null, false);
        setBatchSelectOptions("reportBatchFilter", getValue("reportCourseFilter"), "All Batches", true, null, false);

        renderMaterialCourseChecklist();
        renderAnnouncementCourseChecklist();
        setAnnouncementAllCoursesState();
        updateAttendanceControls();
        const materialFilter = document.getElementById("materialCourseFilter");
        if (materialFilter) {
            const currentFilter = materialFilter.value;
            materialFilter.innerHTML = '<option value="all">All Courses</option>' + uuidOptions.map(function (option) {
                return '<option value="' + escapeHtml(option.value) + '">' + escapeHtml(option.label) + '</option>';
            }).join("");
            materialFilter.value = uuidOptions.some(function (option) { return option.value === currentFilter; }) ? currentFilter : "all";
        }
    }

    function updateMaterialSubjectFilter() {
        const filter = document.getElementById("materialSubjectFilter");
        if (!filter) return;
        const current = filter.value || "all";
        const subjects = Array.from(new Set(notesCache.map(function (note) {
            return String(note.subject || "General");
        }))).sort();
        filter.innerHTML = '<option value="all">All Subjects</option>' + subjects.map(function (subject) {
            return '<option value="' + escapeHtml(subject) + '">' + escapeHtml(subject) + '</option>';
        }).join("");
        filter.value = subjects.includes(current) ? current : "all";
    }

    function getCourseLinkedStudents(courseName) {
        return studentsCache.filter(function (student) {
            return String(student.course || "") === String(courseName || "");
        });
    }

    function getCourseLinkedNotes(courseId) {
        return notesCache.filter(function (note) {
            return getNoteCourseIds(note).includes(String(courseId || ""));
        });
    }

    function renderCourseStats() {
        const stats = (globalStatsCache && globalStatsCache.stats) || {};
        setText("courseStatTotal", stats.total_courses ?? 0);
        setText("courseStatStudents", stats.total_students ?? 0);
        setText("courseStatNotes", stats.total_notes ?? 0);
    }

    function renderCourses() {
        const tbody = document.getElementById("coursesTableBody");
        renderCourseStats();
        if (!tbody) return;
        const query = getValue("courseSearchInput").toLowerCase();
        const rows = coursesCache.filter(function (course) {
            return !query || [getCourseName(course), course.duration, course.total_fee, course.description].join(" ").toLowerCase().includes(query);
        });
        tbody.innerHTML = rows.length ? rows.map(function (course) {
            const courseId = getCourseId(course);
            const courseName = getCourseName(course);
            const studentCount = getCourseLinkedStudents(courseName).length;
            const noteCount = getCourseLinkedNotes(courseId).length;
            return [
                "<tr>",
                "<td><strong>", escapeHtml(courseName), "</strong><small>", escapeHtml(course.description || ""), "</small></td>",
                "<td>", escapeHtml(course.duration || "-"), "</td>",
                "<td>", money(course.total_fee || 0), "</td>",
                "<td>", studentCount, "</td>",
                "<td>", noteCount, "</td>",
                '<td><button type="button" class="table-action-btn" data-edit-course="', escapeHtml(courseId), '">Edit</button> ',
                '<button type="button" class="table-action-btn danger-btn" data-delete-course="', escapeHtml(courseId), '">Delete</button></td>',
                "</tr>"
            ].join("");
        }).join("") : '<tr><td colspan="6" class="admin-empty">' + (coursesCache.length ? "No matching courses." : "No courses available.") + "</td></tr>";
    }

    function clearCourseForm() {
        const form = document.getElementById("courseForm");
        if (form) form.reset();
        setValue("courseRecordId", "");
    }

    function fillCourseForm(courseId) {
        const course = coursesCache.find(function (item) { return getCourseId(item) === String(courseId || ""); });
        if (!course) {
            setPanelMessage("Course record not found.", "error");
            return;
        }
        setValue("courseRecordId", getCourseId(course));
        setValue("courseNameInput", getCourseName(course));
        setValue("courseDurationInput", course.duration || "");
        setValue("courseTotalFeeInput", course.total_fee || "");
        setValue("courseDescriptionInput", course.description || "");
        const form = document.getElementById("courseForm");
        if (form) form.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    async function saveCourse(event) {
        event.preventDefault();
        clearPanelMessage();
        const courseId = getValue("courseRecordId");
        const payload = {
            course_name: getValue("courseNameInput"),
            duration: getValue("courseDurationInput") || null,
            total_fee: getValue("courseTotalFeeInput") ? toNumber(getValue("courseTotalFeeInput")) : null,
            description: getValue("courseDescriptionInput") || null
        };
        if (!payload.course_name) {
            setPanelMessage("Enter course name.", "error");
            return;
        }
        try {
            const client = window.VinayakAuth.getClient();
            const result = courseId
                ? await client.from("courses").update(payload).eq("id", courseId)
                : await client.from("courses").insert([payload]);
            if (result.error) throw result.error;
            setPanelMessage(courseId ? "Course updated successfully." : "Course added successfully.", "success");
            clearCourseForm();
            await loadCourses(true);
            renderDashboard();
            applyStudentFilter(false);
        } catch (error) {
            console.error("Course save failed", error);
            setPanelMessage(error.message || "Could not save course.", "error");
        }
    }

    async function deleteCourse(courseId) {
        const course = coursesCache.find(function (item) { return getCourseId(item) === String(courseId || ""); });
        if (!course) return;
        const studentCount = getCourseLinkedStudents(getCourseName(course)).length;
        const noteCount = getCourseLinkedNotes(getCourseId(course)).length;
        if (studentCount || noteCount) {
            setPanelMessage("Cannot delete this course because it is linked to " + studentCount + " student(s) and " + noteCount + " study material record(s).", "error");
            return;
        }
        if (!window.confirm("Delete course '" + getCourseName(course) + "'? This cannot be undone.")) {
            return;
        }
        try {
            const result = await window.VinayakAuth.getClient().from("courses").delete().eq("id", courseId);
            if (result.error) throw result.error;
            setPanelMessage("Course deleted successfully.", "success");
            await loadCourses(true);
        } catch (error) {
            console.error("Course delete failed", error);
            setPanelMessage(error.message || "Could not delete course.", "error");
        }
    }

    function renderMaterials() {
        const tbody = document.getElementById("materialTableBody");
        if (!tbody) return;
        updateMaterialSubjectFilter();
        const rows = getFilteredNotes();
        const pageData = paginateRows(rows, "material");
        tbody.innerHTML = pageData.rows.length ? pageData.rows.map(function (note) {
            return [
                "<tr>",
                "<td>", escapeHtml(note.title || "Study Material"), "</td>",
                "<td>", escapeHtml(note.subject || "General"), "</td>",
                "<td>", escapeHtml(getMaterialChapter(note) || "-"), "</td>",
                "<td>", escapeHtml(getNoteCourseLabels(note)), "</td>",
                "<td>", escapeHtml(getMaterialSize(note)), "</td>",
                "<td>", escapeHtml(getMaterialUploadDate(note) ? getMaterialUploadDate(note).slice(0, 10) : "-"), "</td>",
                '<td><button type="button" class="table-action-btn" data-preview-material="', escapeHtml(note.id), '">Preview</button> ',
                '<button type="button" class="table-action-btn" data-edit-material="', escapeHtml(note.id), '">Rename</button> ',
                '<button type="button" class="table-action-btn" data-move-material-subject="', escapeHtml(note.id), '">Move Subject</button> ',
                '<button type="button" class="table-action-btn" data-edit-material-courses="', escapeHtml(note.id), '">Assign Courses</button> ',
                '<button type="button" class="table-action-btn" data-remove-material-course="', escapeHtml(note.id), '">Remove Course</button> ',
                '<button type="button" class="table-action-btn" data-replace-material="', escapeHtml(note.id), '">Replace</button> ',
                '<button type="button" class="table-action-btn" data-copy-r2-link="', escapeHtml(note.id), '">Copy R2 Link</button> ',
                '<button type="button" class="table-action-btn danger-btn" data-delete-material="', escapeHtml(note.id), '">Delete</button></td>',
                "</tr>"
            ].join("");
        }).join("") : '<tr><td colspan="7" class="admin-empty">No study material found.</td></tr>';
        renderPagination("materialPagination", "material", pageData.page, pageData.totalPages, pageData.totalItems);
    }

    async function uploadStudyMaterial(event) {
        event.preventDefault();
        clearPanelMessage();
        const courseIds = getSelectedMaterialCourseIds();
        const subject = getValue("materialSubjectInput");
        const chapter = getValue("materialChapterInput");
        const fileInput = document.getElementById("materialFileInput");
        if (!materialUploadQueue.length && fileInput && fileInput.files && fileInput.files.length) {
            addMaterialFiles(fileInput.files);
        }
        const targets = materialUploadQueue.filter(function (item) {
            return item.status === "waiting" || item.status === "failed";
        });
        if (!courseIds.length || !subject || !targets.length) {
            setPanelMessage("Select at least one course, a subject, and one or more PDF files.", "error");
            return;
        }
        targets.forEach(function (item) {
            try {
                validatePdfFile(item.file);
            } catch (error) {
                item.status = "failed";
                item.error = error.message;
            }
        });
        const uploadable = targets.filter(function (item) { return item.status !== "failed"; });
        if (!uploadable.length) {
            renderMaterialUploadQueue();
            setPanelMessage("No valid PDF files to upload.", "error");
            return;
        }
        const button = document.getElementById("materialBulkUploadBtn");
        const cancelButton = document.getElementById("cancelMaterialUploadBtn");
        if (button) button.disabled = true;
        if (cancelButton) cancelButton.hidden = false;
        materialUploadCancelled = false;
        setMaterialUploadStatus("Uploading...");
        setMaterialProgress(0);
        try {
            let completed = materialUploadQueue.filter(function (item) { return item.status === "completed"; }).length;
            const concurrency = 3;
            let cursor = 0;
            async function worker() {
                while (cursor < uploadable.length) {
                    if (materialUploadCancelled) return;
                    const item = uploadable[cursor];
                    cursor += 1;
                    item.status = "uploading";
                    item.error = "";
                    renderMaterialUploadQueue();
                    try {
                        await uploadMaterialToBackend(item.file, getMaterialTitleFromFile(item.file), subject, courseIds, "", {
                            uploadId: item.id,
                            chapter: chapter,
                            uploadedBy: "admin",
                            onProgress: function (progress) {
                                item.progress = progress;
                                renderMaterialUploadQueue();
                            }
                        });
                        item.status = "completed";
                        item.progress = 100;
                        completed += 1;
                        setMaterialProgress(Math.round((completed / materialUploadQueue.length) * 100));
                    } catch (error) {
                        item.status = "failed";
                        item.error = error.message || "Upload failed.";
                    }
                    renderMaterialUploadQueue();
                }
            }
            await Promise.all(Array.from({ length: Math.min(concurrency, uploadable.length) }, worker));
            const failed = materialUploadQueue.filter(function (item) { return item.status === "failed"; }).length;
            setMaterialUploadStatus(failed ? "Completed with failed uploads" : "Completed");
            if (!failed) {
                document.getElementById("materialUploadForm").reset();
                renderMaterialCourseChecklist([]);
                materialUploadQueue = [];
                renderMaterialUploadQueue();
            }
            const fileInput = document.getElementById("materialFileInput");
            const folderInput = document.getElementById("materialFolderInput");
            if (fileInput) fileInput.value = "";
            if (folderInput) folderInput.value = "";
            setPanelMessage("Bulk upload complete. Uploaded: " + completed + ". Failed: " + failed + ".", failed ? "error" : "success");
            await ensureMaterialLoaded(true);
        } catch (error) {
            console.error("Study material upload failed", error);
            setPanelMessage(error.message || "Could not upload study material.", "error");
        } finally {
            if (button) button.disabled = false;
            if (cancelButton) cancelButton.hidden = true;
        }
    }

    function findMaterial(id) {
        return notesCache.find(function (note) { return String(note.id) === String(id); });
    }

    async function previewMaterial(id) {
        try {
            const note = findMaterial(id);
            const key = getMaterialKey(note);
            if (!note || !key) throw new Error("PDF path is missing.");
            const signedUrl = await getR2SignedUrl(key);
            window.location.href = signedUrl;
        } catch (error) {
            console.error("Study material preview failed", error);
            setPanelMessage(error.message || "Could not preview PDF.", "error");
        }
    }

    async function editMaterial(id) {
        const note = findMaterial(id);
        if (!note) return;
        const title = window.prompt("Rename PDF title", note.title || "");
        if (title == null) return;
        try {
            const { error } = await window.VinayakAuth.getClient().from("notes").update({ title: title.trim() || "Study Material" }).eq("id", id);
            if (error) throw error;
            setPanelMessage("Study material renamed.", "success");
            await ensureMaterialLoaded(true);
        } catch (error) {
            console.error("Study material rename failed", error);
            setPanelMessage(error.message || "Could not rename study material.", "error");
        }
    }

    async function moveMaterialSubject(id) {
        const note = findMaterial(id);
        if (!note) return;
        const subject = window.prompt("Move to subject", note.subject || "General");
        if (subject == null) return;
        try {
            const { error } = await window.VinayakAuth.getClient().from("notes").update({ subject: subject.trim() || "General" }).eq("id", id);
            if (error) throw error;
            setPanelMessage("Study material moved to " + (subject.trim() || "General") + ".", "success");
            await ensureMaterialLoaded(true);
        } catch (error) {
            console.error("Study material subject move failed", error);
            setPanelMessage(error.message || "Could not move study material.", "error");
        }
    }

    function resolveCourseIdsFromText(value) {
        const entries = String(value || "").split(",").map(function (item) {
            return normalizeKey(item);
        }).filter(Boolean);
        return Array.from(new Set(entries.map(function (entry) {
            const match = coursesCache.find(function (course) {
                return normalizeKey(getCourseId(course)) === entry || normalizeKey(getCourseName(course)) === entry;
            });
            return match ? getCourseId(match) : "";
        }).filter(Boolean)));
    }

    async function saveMaterialCourseLinks(noteId, courseIds) {
        const client = window.VinayakAuth.getClient();
        const uniqueCourseIds = Array.from(new Set(courseIds.filter(Boolean)));
        if (!uniqueCourseIds.length) {
            throw new Error("Select at least one valid course.");
        }
        const primaryCourseId = uniqueCourseIds[0];
        const updateResult = await client.from("notes").update({ course_id: primaryCourseId }).eq("id", noteId);
        if (updateResult.error) throw updateResult.error;
        const deleteResult = await client.from("material_courses").delete().eq("note_id", noteId);
        if (deleteResult.error) throw deleteResult.error;
        const insertResult = await client.from("material_courses").insert(uniqueCourseIds.map(function (courseId) {
            return { note_id: noteId, course_id: courseId };
        }));
        if (insertResult.error) throw insertResult.error;
    }

    async function editMaterialCourses(id) {
        const note = findMaterial(id);
        if (!note) return;
        const current = getNoteCourseLabels(note);
        const value = window.prompt("Assign courses by course name or UUID, separated by comma", current === "-" ? "" : current);
        if (value == null) return;
        const courseIds = resolveCourseIdsFromText(value);
        if (!courseIds.length) {
            setPanelMessage("No valid courses found. Use exact course names from Course Management.", "error");
            return;
        }
        try {
            await saveMaterialCourseLinks(id, courseIds);
            await ensureMaterialLoaded(true);
            setPanelMessage("Study material course access updated.", "success");
        } catch (error) {
            console.error("Study material course update failed", error);
            setPanelMessage(error.message || "Could not update course access.", "error");
        }
    }

    async function removeMaterialCourse(id) {
        const note = findMaterial(id);
        if (!note) return;
        const currentIds = getNoteCourseIds(note);
        if (currentIds.length <= 1) {
            setPanelMessage("A PDF must stay assigned to at least one course. Use Delete to remove it completely.", "error");
            return;
        }
        const current = getNoteCourseLabels(note);
        const value = window.prompt("Remove which course? Enter exact course name or UUID.\nCurrent: " + current, "");
        if (value == null) return;
        const removeIds = resolveCourseIdsFromText(value);
        if (!removeIds.length) {
            setPanelMessage("No matching course found.", "error");
            return;
        }
        const nextIds = currentIds.filter(function (courseId) {
            return !removeIds.includes(String(courseId));
        });
        if (!nextIds.length) {
            setPanelMessage("Cannot remove all courses from a PDF. Use Delete instead.", "error");
            return;
        }
        try {
            await saveMaterialCourseLinks(id, nextIds);
            await ensureMaterialLoaded(true);
            setPanelMessage("Course access removed.", "success");
        } catch (error) {
            console.error("Study material remove course failed", error);
            setPanelMessage(error.message || "Could not remove course access.", "error");
        }
    }

    async function copyMaterialR2Link(id) {
        const note = findMaterial(id);
        const key = getMaterialKey(note);
        if (!key) {
            setPanelMessage("R2 key is missing for this PDF.", "error");
            return;
        }
        try {
            const signedUrl = await getR2SignedUrl(key);
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(signedUrl);
                setPanelMessage("Secure R2 preview link copied.", "success");
                return;
            }
            window.prompt("Copy R2 link", signedUrl);
        } catch (error) {
            console.error("Copy R2 link failed", error);
            setPanelMessage(error.message || "Could not copy R2 link.", "error");
        }
    }

    async function replaceMaterial(id) {
        const note = findMaterial(id);
        if (!note) return;
        const input = document.createElement("input");
        input.type = "file";
        input.accept = "application/pdf,.pdf";
        input.addEventListener("change", async function () {
            const file = input.files && input.files[0];
            if (!file) return;
            try {
                validatePdfFile(file);
                const noteCourseIds = getNoteCourseIds(note);
                const courseIds = noteCourseIds.length ? noteCourseIds : [note.course_id].filter(Boolean);
                setMaterialProgress(20);
                await uploadMaterialToBackend(file, note.title, note.subject || "General", courseIds, id, { chapter: getMaterialChapter(note), uploadedBy: "admin" });
                setMaterialProgress(100);
                setPanelMessage("PDF replaced successfully.", "success");
                await ensureMaterialLoaded(true);
            } catch (error) {
                console.error("Study material replace failed", error);
                setPanelMessage(error.message || "Could not replace PDF.", "error");
            }
        });
        input.click();
    }

    async function deleteMaterial(id) {
        const note = findMaterial(id);
        if (!note || !window.confirm("Delete this study material PDF and database record?")) return;
        try {
            const client = window.VinayakAuth.getClient();
            await client.from("material_courses").delete().eq("note_id", id);
            const deleteResult = await client.from("notes").delete().eq("id", id);
            if (deleteResult.error) throw deleteResult.error;
            const key = getMaterialKey(note);
            if (key) {
                await deletePdfFromR2(key);
            }
            setPanelMessage("Study material deleted.", "success");
            await ensureMaterialLoaded(true);
        } catch (error) {
            console.error("Study material delete failed", error);
            setPanelMessage(error.message || "Could not delete study material.", "error");
        }
    }

    function getAnnouncementTitle(item) {
        return String((item && (item.title || item.heading)) || "Announcement");
    }

    function getAnnouncementContent(item) {
        return String((item && (item.content || item.message || item.description)) || "");
    }

    function getAnnouncementCourseIds(item) {
        const raw = item && (item.target_courses || item.course_ids || item.courses || item.target_course || item.course_id);
        if (!raw) return [];
        if (Array.isArray(raw)) return raw.map(String).filter(Boolean);
        if (typeof raw === "string") {
            try {
                const parsed = JSON.parse(raw);
                if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
            } catch (error) {}
            return raw.split(",").map(function (entry) { return entry.trim(); }).filter(Boolean);
        }
        return [String(raw)];
    }

    function isAnnouncementAllCourses(item) {
        if (!item) return false;
        const value = String(item.all_courses == null ? "" : item.all_courses).trim().toLowerCase();
        return item.all_courses === true || value === "true" || value === "1" || item.target === "all" || item.audience === "all";
    }

    function isAnnouncementPinned(item) {
        if (!item) return false;
        if (item.is_pinned === true || item.pinned === true) return true;
        return Number(item.is_pinned || item.pinned || 0) === 1;
    }

    function getAnnouncementAudienceLabel(item) {
        if (isAnnouncementAllCourses(item)) return "All Courses";
        const ids = getAnnouncementCourseIds(item);
        const labels = ids.map(getCourseLabelById).filter(Boolean);
        return labels.length ? labels.join(", ") : "Selected Courses";
    }

    function setAnnouncementAllCoursesState() {
        const allInput = document.getElementById("announcementAllCoursesInput");
        const picker = document.getElementById("announcementCourseChecklist");
        const disabled = Boolean(allInput && allInput.checked);
        if (picker) {
            picker.classList.toggle("is-disabled", disabled);
            picker.querySelectorAll("input").forEach(function (input) {
                input.disabled = disabled;
            });
        }
    }

    function clearAnnouncementForm() {
        const form = document.getElementById("announcementForm");
        if (form) form.reset();
        setValue("announcementRecordId", "");
        const editor = document.getElementById("announcementContentInput");
        if (editor) editor.innerHTML = "";
        const allInput = document.getElementById("announcementAllCoursesInput");
        if (allInput) allInput.checked = true;
        renderAnnouncementCourseChecklist([]);
        setAnnouncementAllCoursesState();
    }

    function fillAnnouncementForm(id) {
        const item = announcementsCache.find(function (row) { return String(row.id) === String(id); });
        if (!item) return;
        setValue("announcementRecordId", item.id);
        setValue("announcementTitleInput", getAnnouncementTitle(item));
        setValue("announcementExpiryInput", item.expires_at ? String(item.expires_at).slice(0, 10) : "");
        const editor = document.getElementById("announcementContentInput");
        if (editor) editor.innerHTML = getAnnouncementContent(item);
        const pinned = document.getElementById("announcementPinnedInput");
        if (pinned) pinned.checked = isAnnouncementPinned(item);
        const allInput = document.getElementById("announcementAllCoursesInput");
        if (allInput) allInput.checked = isAnnouncementAllCourses(item);
        renderAnnouncementCourseChecklist(getAnnouncementCourseIds(item));
        setAnnouncementAllCoursesState();
        const form = document.getElementById("announcementForm");
        if (form) form.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    function renderAnnouncementsAdmin() {
        const tbody = document.getElementById("announcementTableBody");
        if (!tbody) return;
        const rows = announcementsCache.slice().sort(function (a, b) {
            const pinnedDiff = Number(isAnnouncementPinned(b)) - Number(isAnnouncementPinned(a));
            if (pinnedDiff) return pinnedDiff;
            return String(b.created_at || "").localeCompare(String(a.created_at || ""));
        });
        tbody.innerHTML = rows.length ? rows.map(function (item) {
            const pinned = isAnnouncementPinned(item);
            return [
                "<tr>",
                "<td><strong>", escapeHtml(getAnnouncementTitle(item)), "</strong><small>", escapeHtml(getAnnouncementContent(item).replace(/<[^>]+>/g, "").slice(0, 90)), "</small></td>",
                "<td>", escapeHtml(getAnnouncementAudienceLabel(item)), "</td>",
                '<td><span class="status-badge ', pinned ? "status-paid" : "status-due", '">', pinned ? "Pinned" : "Normal", "</span></td>",
                "<td>", escapeHtml(item.expires_at ? String(item.expires_at).slice(0, 10) : "No expiry"), "</td>",
                '<td><button type="button" class="table-action-btn" data-edit-announcement="', escapeHtml(item.id), '">Edit</button> ',
                '<button type="button" class="table-action-btn" data-toggle-announcement-pin="', escapeHtml(item.id), '">', pinned ? "Unpin" : "Pin", "</button> ",
                '<button type="button" class="table-action-btn danger-btn" data-delete-announcement="', escapeHtml(item.id), '">Delete</button></td>',
                "</tr>"
            ].join("");
        }).join("") : '<tr><td colspan="5" class="admin-empty">No announcements found.</td></tr>';
        renderServerPagination("announcementPagination", "announcements");
    }

    async function saveAnnouncement(event) {
        event.preventDefault();
        clearPanelMessage();
        const id = getValue("announcementRecordId");
        const editor = document.getElementById("announcementContentInput");
        const allInput = document.getElementById("announcementAllCoursesInput");
        const allCourses = Boolean(allInput && allInput.checked);
        const selectedCourses = allCourses ? [] : getSelectedAnnouncementCourseIds();
        const title = getValue("announcementTitleInput");
        const content = editor ? editor.innerHTML.trim() : "";
        if (!title || !content) {
            setPanelMessage("Enter announcement title and content.", "error");
            return;
        }
        if (!allCourses && !selectedCourses.length) {
            setPanelMessage("Select at least one target course or choose All Courses.", "error");
            return;
        }
        const payload = {
            title: title,
            content: content,
            message: content.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
            is_pinned: document.getElementById("announcementPinnedInput") && document.getElementById("announcementPinnedInput").checked ? 1 : 0,
            all_courses: allCourses ? "true" : "false",
            target_course: allCourses ? null : (selectedCourses[0] || null),
            target_courses: allCourses ? "[]" : JSON.stringify(selectedCourses),
            expires_at: getValue("announcementExpiryInput") || null
        };
        if (!id) {
            payload.created_at = new Date().toISOString();
        }
        try {
            const client = window.VinayakAuth.getClient();
            const result = id
                ? await client.from("announcements").update(payload).eq("id", id)
                : await client.from("announcements").insert([payload]);
            if (result.error) throw result.error;
            setPanelMessage(id ? "Announcement updated." : "Announcement published.", "success");
            clearAnnouncementForm();
            await ensureAnnouncementsLoaded(true);
        } catch (error) {
            console.error("Announcement save failed", error);
            setPanelMessage(error.message || "Could not save announcement.", "error");
        }
    }

    async function toggleAnnouncementPin(id) {
        const item = announcementsCache.find(function (row) { return String(row.id) === String(id); });
        if (!item) return;
        try {
            const pinned = !isAnnouncementPinned(item);
            const result = await window.VinayakAuth.getClient().from("announcements").update({ is_pinned: pinned ? 1 : 0 }).eq("id", id);
            if (result.error) throw result.error;
            await ensureAnnouncementsLoaded(true);
            setPanelMessage(pinned ? "Announcement pinned." : "Announcement unpinned.", "success");
        } catch (error) {
            console.error("Announcement pin update failed", error);
            setPanelMessage(error.message || "Could not update pinned state.", "error");
        }
    }

    async function deleteAnnouncement(id) {
        const item = announcementsCache.find(function (row) { return String(row.id) === String(id); });
        if (!item || !window.confirm("Delete announcement '" + getAnnouncementTitle(item) + "'?")) return;
        try {
            const result = await window.VinayakAuth.getClient().from("announcements").delete().eq("id", id);
            if (result.error) throw result.error;
            await ensureAnnouncementsLoaded(true);
            setPanelMessage("Announcement deleted.", "success");
        } catch (error) {
            console.error("Announcement delete failed", error);
            setPanelMessage(error.message || "Could not delete announcement.", "error");
        }
    }

    function updateBatchControls() {
        const courseOptions = getCourseOptions().map(function (course) {
            return { value: course.id, label: course.name };
        });
        setSelectOptions("batchCourseInput", courseOptions, "Select course", "No courses available");
        setFilterOptions("batchCourseFilter", courseOptions, "All Courses");
        setFilterOptions("reportCourseFilter", courseOptions, "All Courses");
        setBatchSelectOptions("newBatch", getSelectedCourseIdFromStudentSelect("newStudentCourse"), "Select batch", false);
        setBatchSelectOptions("editBatch", getSelectedCourseIdFromStudentSelect("editStudentCourse"), "Select batch", false, getValue("editBatch"), false);
        setBatchSelectOptions("reportBatchFilter", getValue("reportCourseFilter"), "All Batches", true, null, false);
        updateBatchFilter();
        updateAttendanceControls();
    }

    function getBatchStudents(batchId) {
        return studentsCache.filter(function (student) {
            return getStudentBatchId(student) === String(batchId || "");
        });
    }

    function renderBatches() {
        const tbody = document.getElementById("batchesTableBody");
        if (!tbody) return;
        const query = getValue("batchSearchInput").toLowerCase();
        const courseId = getValue("batchCourseFilter");
        const status = getValue("batchStatusFilter");
        const rows = batchesCache.filter(function (batch) {
            const courseLabel = getCourseLabelById(batch[DB.batches.courseId]);
            const matchesQuery = !query || [getBatchName(batch), courseLabel].some(function (value) {
                return String(value || "").toLowerCase().includes(query);
            });
            return matchesQuery && (!courseId || String(batch[DB.batches.courseId] || "") === courseId) && (!status || getBatchStatus(batch) === status);
        });
        const stats = (globalStatsCache && globalStatsCache.stats) || {};
        setText("batchStatTotal", stats.total_batches ?? 0);
        setText("batchStatActive", stats.active_batches ?? 0);
        setText("batchStatStudents", stats.linked_batch_students ?? 0);
        tbody.innerHTML = rows.length ? rows.map(function (batch) {
            const id = getBatchId(batch);
            const totalStudents = getBatchStudents(id).length;
            const statusClass = getBatchStatus(batch) === "Active" ? "status-paid" : "status-due";
            return [
                "<tr><td>", escapeHtml(getBatchName(batch)), "</td><td>", escapeHtml(getCourseLabelById(batch[DB.batches.courseId])), "</td><td>",
                escapeHtml(splitBatchTiming(batch).start || "-"), "</td><td>", escapeHtml(splitBatchTiming(batch).end || "-"), "</td><td>", totalStudents,
                '</td><td><span class="status-badge ', statusClass, '">', escapeHtml(getBatchStatus(batch)), "</span></td><td><div class=\"erp-row-actions\">",
                '<button type="button" class="table-action-btn" data-view-batch="', escapeHtml(id), '">View</button>',
                '<button type="button" class="table-action-btn" data-edit-batch="', escapeHtml(id), '">Edit</button>',
                '<button type="button" class="table-action-btn" data-toggle-batch="', escapeHtml(id), '">', getBatchStatus(batch) === "Active" ? "Deactivate" : "Activate", "</button>",
                '<button type="button" class="table-action-btn danger-btn" data-delete-batch="', escapeHtml(id), '">Delete</button>',
                "</div></td></tr>"
            ].join("");
        }).join("") : '<tr><td colspan="7" class="admin-empty">No batches found.</td></tr>';
    }

    function clearBatchForm() {
        const form = document.getElementById("batchForm");
        if (form) form.reset();
        setValue("batchRecordId", "");
        setValue("batchStatusInput", "Active");
    }

    function fillBatchForm(batchId) {
        const batch = getBatchById(batchId);
        if (!batch) {
            setPanelMessage("Batch record not found.", "error");
            return;
        }
        setValue("batchRecordId", getBatchId(batch));
        const timing = splitBatchTiming(batch);
        setValue("batchCourseInput", batch[DB.batches.courseId] || "");
        setValue("batchNameInput", getBatchName(batch));
        setValue("batchStartTimeInput", timing.start || "");
        setValue("batchEndTimeInput", timing.end || "");
        setValue("batchStatusInput", getBatchStatus(batch));
        const form = document.getElementById("batchForm");
        if (form) form.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    async function saveBatch(event) {
        event.preventDefault();
        clearPanelMessage();
        const id = getValue("batchRecordId");
        const payload = {
            course_id: getValue("batchCourseInput"),
            batch_name: getValue("batchNameInput"),
            timing: [getValue("batchStartTimeInput"), getValue("batchEndTimeInput")].filter(Boolean).join(" - "),
            status: getValue("batchStatusInput") || "Active"
        };
        if (!payload.course_id || !payload.batch_name || !getValue("batchStartTimeInput") || !getValue("batchEndTimeInput")) {
            setPanelMessage("Fill course, batch name, start time, and end time.", "error");
            return;
        }
        try {
            const client = window.VinayakAuth.getClient();
            const result = id
                ? await client.from(DB.batches.table).update(payload).eq(DB.batches.id, id)
                : await client.from(DB.batches.table).insert([payload]);
            if (result.error) throw result.error;
            clearBatchForm();
            await ensureBatchesLoaded(true);
            setPanelMessage(id ? "Batch updated." : "Batch created.", "success");
        } catch (error) {
            console.error("Batch save failed", error);
            setPanelMessage(error.message || "Could not save batch.", "error");
        }
    }

    async function toggleBatchStatus(batchId) {
        const batch = getBatchById(batchId);
        if (!batch) return;
        const status = getBatchStatus(batch) === "Active" ? "Inactive" : "Active";
        const result = await window.VinayakAuth.getClient().from(DB.batches.table).update({ status: status }).eq(DB.batches.id, batchId);
        if (result.error) {
            setPanelMessage(result.error.message || "Could not update batch status.", "error");
            return;
        }
        await ensureBatchesLoaded(true);
        setPanelMessage("Batch " + status.toLowerCase() + ".", "success");
    }

    async function deleteBatch(batchId) {
        const batch = getBatchById(batchId);
        if (!batch) return;
        if (getBatchStudents(batchId).length) {
            setPanelMessage("This batch contains students. Transfer students before deleting.", "error");
            return;
        }
        if (!window.confirm("Delete batch '" + getBatchName(batch) + "'?")) return;
        const result = await window.VinayakAuth.getClient().from(DB.batches.table).delete().eq(DB.batches.id, batchId);
        if (result.error) {
            setPanelMessage(result.error.message || "Could not delete batch.", "error");
            return;
        }
        await ensureBatchesLoaded(true);
        setPanelMessage("Batch deleted.", "success");
    }

    function getStudentAttendancePercentage(studentId) {
        const rows = attendanceReportCache && attendanceReportCache.rows ? attendanceReportCache.rows.filter(function (row) {
            return String(row.student_id || "") === String(studentId || "");
        }) : [];
        if (!rows.length) return "-";
        const present = rows.filter(function (row) { return normalizeAttendanceValue(row.status) === "Present"; }).length;
        return Math.round((present / rows.length) * 100) + "%";
    }

    function renderBatchDetails() {
        const card = document.getElementById("batchDetailsCard");
        const tbody = document.getElementById("batchStudentsTableBody");
        if (!card || !tbody || !activeBatchDetailsId) return;
        const batch = getBatchById(activeBatchDetailsId);
        const query = getValue("batchStudentSearchInput").toLowerCase();
        const students = getBatchStudents(activeBatchDetailsId).filter(function (student) {
            return !query || [getIdentifier(student), student.name, student.mobile].some(function (value) {
                return String(value || "").toLowerCase().includes(query);
            });
        });
        setText("batchDetailsMeta", batch ? [getBatchName(batch), getCourseLabelById(batch[DB.batches.courseId]), getBatchTiming(batch)].join(" | ") : "Batch details");
        setBatchSelectOptions("batchTransferTargetInput", batch && batch[DB.batches.courseId], "Transfer to batch", false);
        const transferSelect = document.getElementById("batchTransferTargetInput");
        if (transferSelect) {
            Array.from(transferSelect.options).forEach(function (option) {
                if (option.value === activeBatchDetailsId) option.disabled = true;
            });
        }
        tbody.innerHTML = students.length ? students.map(function (student) {
            const id = getIdentifier(student);
            const fees = getStudentFees(id);
            const photo = student.photo_url || student.photo || "";
            return [
                '<tr><td><input type="checkbox" name="batchStudentSelect" value="', escapeHtml(id), '"></td><td>',
                photo ? '<img src="' + escapeHtml(photo) + '" alt="" class="student-avatar">' : '<span class="student-avatar student-avatar-fallback">' + escapeHtml(String(student.name || id).slice(0, 1).toUpperCase()) + '</span>',
                "</td><td>", escapeHtml(id), "</td><td>", escapeHtml(student.name || "-"), "</td><td>", escapeHtml(student.mobile || "-"), "</td><td>",
                escapeHtml(student.admission_date || "-"), "</td><td>", escapeHtml(getStudentAttendancePercentage(id)), "</td><td>",
                escapeHtml(fees.status || student.fees_status || "-"), "</td></tr>"
            ].join("");
        }).join("") : '<tr><td colspan="8" class="admin-empty">No students found in this batch.</td></tr>';
        card.hidden = false;
    }

    async function openBatchDetails(batchId) {
        activeBatchDetailsId = batchId;
        const batch = getBatchById(batchId);
        if (batch) {
            try {
                const params = new URLSearchParams();
                params.set("course_id", batch[DB.batches.courseId]);
                params.set("batch_id", batchId);
                const result = await attendanceRequest("/api/attendance/report?" + params.toString());
                attendanceReportCache = { rows: result.rows || [] };
            } catch (error) {
                console.warn("Batch attendance percentage load failed", error);
            }
        }
        renderBatchDetails();
        const card = document.getElementById("batchDetailsCard");
        if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    function getSelectedBatchStudentIds() {
        return Array.from(document.querySelectorAll('[name="batchStudentSelect"]:checked')).map(function (input) {
            return input.value;
        }).filter(Boolean);
    }

    async function transferSelectedStudents() {
        const studentIds = getSelectedBatchStudentIds();
        const destinationBatchId = getValue("batchTransferTargetInput");
        const destinationBatch = getBatchById(destinationBatchId);
        if (!studentIds.length || !destinationBatch) {
            setPanelMessage("Select students and a destination batch.", "error");
            return;
        }
        if (!window.confirm("Transfer " + studentIds.length + " student(s) to " + getBatchName(destinationBatch) + "?")) return;
        const payload = {
            batch_id: destinationBatchId,
            batch: getBatchName(destinationBatch),
            course_id: destinationBatch[DB.batches.courseId],
            course: getCourseLabelById(destinationBatch[DB.batches.courseId])
        };
        const result = await window.VinayakAuth.getClient()
            .from(window.VinayakAuth.getStudentsTableName())
            .update(payload)
            .in(window.VinayakAuth.getStudentIdentifierColumn(), studentIds);
        if (result.error) {
            setPanelMessage(result.error.message || "Could not transfer students.", "error");
            return;
        }
        setPanelMessage("Students transferred.", "success");
        await refreshAll();
        openBatchDetails(activeBatchDetailsId);
    }

    function updateReportControls() {
        const courseOptions = getCourseOptions().map(function (course) {
            return { value: course.id, label: course.name };
        });
        setFilterOptions("reportCourseFilter", courseOptions, "All Courses");
        setBatchSelectOptions("reportBatchFilter", getValue("reportCourseFilter"), "All Batches", true, null, false);
    }

    async function renderReports() {
        const tbody = document.getElementById("reportsTableBody");
        if (!tbody) return;
        const courseId = getValue("reportCourseFilter");
        const batchId = getValue("reportBatchFilter");
        let reportRows = [];
        try {
            const rows = await fetchAdminPage("/api/admin/student-report", "reports", {
                course_id: courseId,
                batch_id: batchId,
                search: getValue("adminGlobalSearch")
            });
            reportRows = rows.map(function (row) {
                const student = row.student || {};
                return { student: student, id: getIdentifier(student), fees: row.fees || {} };
            });
        } catch (error) {
            console.error("Student report fetch failed", error);
            setPanelMessage(error.message || "Could not load reports.", "error");
        }
        const totalFee = reportRows.reduce(function (sum, row) { return sum + toNumber(row.fees.total_fee); }, 0);
        const paid = reportRows.reduce(function (sum, row) { return sum + toNumber(row.fees.paid_amount || row.fees.admission_fee); }, 0);
        const pending = reportRows.reduce(function (sum, row) { return sum + toNumber(row.fees.remaining_fee); }, 0);
        setText("reportStudentCount", reportRows.length);
        setText("reportFeeTotal", money(totalFee));
        setText("reportFeePaid", money(paid));
        setText("reportFeePending", money(pending));
        tbody.innerHTML = reportRows.length ? reportRows.map(function (row) {
            return "<tr><td>" + escapeHtml(row.id) + "</td><td>" + escapeHtml(row.student.name || "-") + "</td><td>" + escapeHtml(row.student.course || "-") + "</td><td>" + escapeHtml(getStudentBatchName(row.student) || "-") + "</td><td>" + escapeHtml(row.student.mobile || "-") + "</td><td>" + escapeHtml(row.fees.status || row.student.fees_status || "-") + "</td><td>" + money(row.fees.remaining_fee) + "</td></tr>";
        }).join("") : '<tr><td colspan="7" class="admin-empty">No report rows found.</td></tr>';
        renderServerPagination("reportsPagination", "reports");
    }

    function getStoredAdminId() {
        try {
            const session = JSON.parse(window.localStorage.getItem("admin_session") || "{}");
            return session.adminId || session.username || "admin";
        } catch (error) {
            return "admin";
        }
    }

    function updateAttendanceControls() {
        const courseOptions = getCourseOptions().map(function (course) {
            return { value: course.id, label: course.name };
        });
        setSelectOptions("attendanceCourseInput", courseOptions, "Select course", "No courses available");
        setFilterOptions("attendanceEditCourseFilter", courseOptions, "Select Course");
        setFilterOptions("attendanceReportCourseFilter", courseOptions, "All Courses");
        loadAttendanceBatchesFor("attendanceCourseInput", "attendanceBatchInput", true);
        loadAttendanceBatchesFor("attendanceEditCourseFilter", "attendanceEditBatchFilter", true);
        loadAttendanceBatchesFor("attendanceReportCourseFilter", "attendanceReportBatchFilter", false);
    }

    function getAttendanceCourseLabel(courseId) {
        const match = getCourseOptions().find(function (course) {
            return String(course.id) === String(courseId);
        });
        return match ? match.name : String(courseId || "-");
    }

    function formatDateTime(value) {
        if (!value) return "-";
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return String(value);
        return date.toLocaleString();
    }

    function formatDateOnly(value) {
        if (!value) return "-";
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return String(value).slice(0, 10) || "-";
        return date.toLocaleDateString();
    }

    function formatTimeOnly(value) {
        if (!value) return "-";
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return String(value);
        return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    }

    function normalizeAttendanceValue(status) {
        const normalized = String(status || "").trim().toLowerCase();
        if (normalized === "present") return "Present";
        if (normalized === "absent") return "Absent";
        if (normalized === "late") return "Late";
        if (normalized === "leave") return "Leave";
        return "";
    }

    function attendanceStatusClass(status) {
        const normalized = normalizeAttendanceValue(status);
        if (normalized === "Present") return "status-paid";
        if (normalized === "Absent") return "status-due";
        if (normalized === "Late") return "status-waiting";
        if (normalized === "Leave") return "status-active";
        return "status-waiting";
    }

    function attendanceStatusLabel(status) {
        return normalizeAttendanceValue(status) || "Not Marked";
    }

    function attendanceStatusOptions(value) {
        const selected = normalizeAttendanceValue(value);
        return ["", "Present", "Absent", "Late", "Leave"].map(function (status) {
            const label = status || "Select";
            return '<option value="' + escapeHtml(status) + '"' + (status === selected ? " selected" : "") + '>' + escapeHtml(label) + '</option>';
        }).join("");
    }

    async function attendanceRequest(path, options) {
        const response = await apiFetch(path, Object.assign({
            headers: { "Content-Type": "application/json" }
        }, options || {}));
        const payload = await response.json().catch(function () { return {}; });
        if (!response.ok || payload.success === false) {
            throw new Error(payload.message || payload.error || "Attendance request failed.");
        }
        return payload;
    }

    async function loadAttendanceBatchesFor(courseSelectId, batchSelectId, requireCourse) {
        const courseId = getValue(courseSelectId);
        const batchSelect = document.getElementById(batchSelectId);
        if (!batchSelect) return [];
        if (!courseId && requireCourse) {
            setSelectOptions(batchSelectId, [], "Select course first", "No batches found");
            return [];
        }
        const params = new URLSearchParams();
        if (courseId) params.set("course_id", courseId);
        try {
            const result = await attendanceRequest("/api/attendance/batches" + (params.toString() ? "?" + params.toString() : ""));
            const options = (result.batches || []).map(function (batch) {
                return { value: batch.id || batch.name, label: batch.name || batch.id };
            });
            setSelectOptions(batchSelectId, options, requireCourse ? "Select batch" : "All Batches", "No batches found");
            return options;
        } catch (error) {
            console.error("Attendance batch list failed", error);
            setSelectOptions(batchSelectId, [], requireCourse ? "Select batch" : "All Batches", "No batches found");
            return [];
        }
    }

    async function loadAttendanceDashboard() {
        try {
            const result = await attendanceRequest("/api/attendance/dashboard");
            renderAttendanceSummary(result.summary || {});
        } catch (error) {
            console.warn("Attendance dashboard cards failed", error);
        }
    }

    function renderAttendanceSummary(summary) {
        setText("attendanceTotalStudents", summary.total_students || 0);
        setText("attendancePresentCount", summary.present || 0);
        setText("attendanceAbsentCount", summary.absent || 0);
        setText("attendanceLateCount", summary.late || 0);
        setText("attendanceLeaveCount", summary.leave || 0);
        setText("attendancePercentage", (summary.attendance_percentage || 0) + "%");
    }

    async function startAttendance(event) {
        event.preventDefault();
        const payload = {
            course_id: getValue("attendanceCourseInput"),
            batch_id: getValue("attendanceBatchInput"),
            duration_minutes: Math.max(1, Math.floor(toNumber(getValue("attendanceDurationInput")) || 5)),
            created_by: getStoredAdminId()
        };
        if (!payload.course_id || !payload.batch_id) {
            setPanelMessage("Select course and batch before starting attendance.", "error");
            return;
        }
        try {
            const button = document.getElementById("startAttendanceBtn");
            if (button) button.disabled = true;
            const result = await attendanceRequest("/api/attendance/start", {
                method: "POST",
                body: JSON.stringify(payload)
            });
            activeAttendanceSessionId = result.session && result.session.id ? result.session.id : "";
            renderLiveAttendance(result, "attendanceLiveTableBody");
            startAttendancePolling();
            setPanelMessage("Attendance started. Changes auto-save.", "success");
        } catch (error) {
            console.error("Attendance start failed", error);
            setPanelMessage(error.message || "Could not start attendance.", "error");
        } finally {
            const button = document.getElementById("startAttendanceBtn");
            if (button) button.disabled = false;
        }
    }

    function renderAttendanceRows(rows, targetId, session) {
        const tbody = document.getElementById(targetId);
        if (!tbody) return;
        tbody.innerHTML = rows.length ? rows.map(function (row) {
            const sessionId = row.session_id || (session && session.id) || "";
            return '<tr><td>' + escapeHtml(row.student_name || "-") + '</td><td>' + escapeHtml(row.student_id || "-") + '</td><td>' + escapeHtml(row.batch || (session && session.batch_id) || "-") + '</td><td><select data-attendance-session="' + escapeHtml(sessionId) + '" data-attendance-student="' + escapeHtml(row.student_id || "") + '" data-attendance-target="' + escapeHtml(targetId) + '">' + attendanceStatusOptions(row.status) + '</select></td><td><input type="text" value="' + escapeHtml(row.remarks || "") + '" data-attendance-remarks="' + escapeHtml(row.student_id || "") + '" data-attendance-session="' + escapeHtml(sessionId) + '" data-attendance-target="' + escapeHtml(targetId) + '" placeholder="Remarks"></td><td>' + escapeHtml(formatDateTime(row.marked_at)) + '</td></tr>';
        }).join("") : '<tr><td colspan="6" class="admin-empty">No students found for selected batch.</td></tr>';
    }

    function renderLiveAttendance(payload, targetId) {
        const session = payload.session || {};
        const rows = payload.students || [];
        renderAttendanceSummary(payload.summary || {});
        setText("attendanceLiveMeta", session.id ? [getAttendanceCourseLabel(session.course_id), session.batch_id || "Batch", formatDateTime(session.created_at)].join(" | ") : "Start attendance to load students.");
        renderAttendanceRows(rows, targetId || "attendanceLiveTableBody", session);
    }

    async function refreshLiveAttendance() {
        if (!activeAttendanceSessionId) return;
        try {
            const result = await attendanceRequest("/api/attendance/live/" + encodeURIComponent(activeAttendanceSessionId));
            renderLiveAttendance(result, "attendanceLiveTableBody");
        } catch (error) {
            console.error("Live attendance refresh failed", error);
            stopAttendancePolling();
        }
    }

    function startAttendancePolling() {
        stopAttendancePolling();
        startAttendanceRealtime();
        if (document.hidden) return;
        attendancePollTimer = window.setInterval(function () {
            if (!attendanceRealtimeActive) refreshLiveAttendance();
        }, 15000);
    }

    function stopAttendancePolling() {
        if (attendancePollTimer) {
            window.clearInterval(attendancePollTimer);
            attendancePollTimer = null;
        }
        stopAttendanceRealtime();
    }

    function startAttendanceRealtime() {
        stopAttendanceRealtime();
        if (!activeAttendanceSessionId || !window.VinayakAuth || typeof window.VinayakAuth.getClient !== "function") return;
        try {
            const client = window.VinayakAuth.getClient();
            if (!client || typeof client.channel !== "function") return;
            attendanceRealtimeActive = false;
            attendanceRealtimeChannel = client
                .channel("attendance-live-" + activeAttendanceSessionId)
                .on("postgres_changes", {
                    event: "*",
                    schema: "public",
                    table: "attendance_responses",
                    filter: "session_id=eq." + activeAttendanceSessionId
                }, function () {
                    refreshLiveAttendance();
                })
                .subscribe(function (status) {
                    attendanceRealtimeActive = status === "SUBSCRIBED";
                    if (attendanceRealtimeActive && attendancePollTimer) {
                        window.clearInterval(attendancePollTimer);
                        attendancePollTimer = null;
                    }
                });
        } catch (error) {
            console.warn("Admin attendance realtime setup failed; polling remains active.", error);
        }
    }

    function stopAttendanceRealtime() {
        if (!attendanceRealtimeChannel || !window.VinayakAuth || typeof window.VinayakAuth.getClient !== "function") {
            attendanceRealtimeChannel = null;
            attendanceRealtimeActive = false;
            return;
        }
        try {
            const client = window.VinayakAuth.getClient();
            if (client && typeof client.removeChannel === "function") client.removeChannel(attendanceRealtimeChannel);
        } catch (error) {
            console.warn("Admin attendance realtime cleanup failed", error);
        }
        attendanceRealtimeChannel = null;
        attendanceRealtimeActive = false;
    }

    function stopAttendanceRuntime() {
        stopAttendancePolling();
    }

    function handleAdminVisibilityChange() {
        if (!activeAttendanceSessionId) return;
        if (document.hidden) {
            stopAttendanceRuntime();
            return;
        }
        startAttendancePolling();
        refreshLiveAttendance();
    }

    function getAttendanceRowRemark(studentId, sessionId, targetId) {
        const input = Array.from(document.querySelectorAll("[data-attendance-remarks]")).find(function (field) {
            return String(field.getAttribute("data-attendance-remarks") || "") === String(studentId || "")
                && String(field.getAttribute("data-attendance-session") || "") === String(sessionId || "")
                && String(field.getAttribute("data-attendance-target") || "") === String(targetId || "");
        });
        return input ? input.value : "";
    }

    async function markAttendance(sessionId, studentId, status, remarks, targetId) {
        const normalized = normalizeAttendanceValue(status);
        if (!sessionId || !studentId || !normalized) return;
        try {
            const result = await attendanceRequest("/api/attendance/mark", {
                method: "POST",
                body: JSON.stringify({
                    session_id: sessionId,
                    student_id: studentId,
                    status: normalized,
                    remarks: remarks || ""
                })
            });
            if (targetId === "attendanceEditTableBody") {
                renderAttendanceRows(result.students || [], targetId, result.session || {});
            } else {
                renderLiveAttendance(result, targetId || "attendanceLiveTableBody");
            }
            setPanelMessage("Attendance auto-saved.", "success");
        } catch (error) {
            console.error("Attendance mark failed", error);
            setPanelMessage(error.message || "Could not update attendance.", "error");
        }
    }

    async function loadAttendanceEdit() {
        const params = new URLSearchParams();
        const courseId = getValue("attendanceEditCourseFilter");
        const batchId = getValue("attendanceEditBatchFilter");
        const date = getValue("attendanceEditDateFilter") || getTodayDateString();
        if (!courseId || !batchId) {
            setPanelMessage("Select course and batch to edit attendance.", "error");
            return;
        }
        params.set("course_id", courseId);
        params.set("batch_id", batchId);
        params.set("date", date);
        try {
            const result = await attendanceRequest("/api/attendance/edit?" + params.toString());
            renderAttendanceRows(result.students || [], "attendanceEditTableBody", result.session || {});
            renderAttendanceSummary(result.summary || {});
        } catch (error) {
            console.error("Attendance edit load failed", error);
            setPanelMessage(error.message || "Could not load attendance edit.", "error");
        }
    }

    function getReportFilters() {
        const params = new URLSearchParams();
        if (getValue("attendanceReportFromDate")) params.set("from_date", getValue("attendanceReportFromDate"));
        if (getValue("attendanceReportToDate")) params.set("to_date", getValue("attendanceReportToDate"));
        if (getValue("attendanceReportCourseFilter")) params.set("course_id", getValue("attendanceReportCourseFilter"));
        if (getValue("attendanceReportBatchFilter")) params.set("batch_id", getValue("attendanceReportBatchFilter"));
        if (getValue("attendanceReportStudentFilter")) params.set("student_id", getValue("attendanceReportStudentFilter"));
        if (getValue("attendanceReportStatusFilter")) params.set("status", getValue("attendanceReportStatusFilter"));
        return params;
    }

    async function loadAttendanceReport() {
        try {
            const params = getReportFilters();
            params.set("page", paginationState.attendanceReport || 1);
            params.set("limit", PAGE_SIZES.attendanceReport || 50);
            const result = await attendanceRequest("/api/attendance/report" + (params.toString() ? "?" + params.toString() : ""));
            attendanceReportCache = { rows: result.rows || [] };
            serverPageState.attendanceReport = {
                page: result.page || 1,
                limit: result.limit || (PAGE_SIZES.attendanceReport || 50),
                total: result.total || 0,
                total_pages: result.total_pages || 1
            };
            renderAttendanceReport();
            setText("attendanceReportMeta", (result.total || (result.rows || []).length) + " report rows found.");
        } catch (error) {
            console.error("Attendance report failed", error);
            setPanelMessage(error.message || "Could not generate attendance report.", "error");
        }
    }

    function getSortedAttendanceReportRows() {
        const cache = attendanceReportCache || { rows: [] };
        const rows = (cache.rows || []).slice();
        const sort = window.__attendanceReportSort || { key: "date", direction: "desc" };
        rows.sort(function (a, b) {
            const left = String(a[sort.key] || "").toLowerCase();
            const right = String(b[sort.key] || "").toLowerCase();
            if (left < right) return sort.direction === "asc" ? -1 : 1;
            if (left > right) return sort.direction === "asc" ? 1 : -1;
            return 0;
        });
        return rows;
    }

    function renderAttendanceReport() {
        const tbody = document.getElementById("attendanceReportTableBody");
        if (!tbody) return;
        const rows = getSortedAttendanceReportRows();
        tbody.innerHTML = rows.length ? rows.map(function (row) {
            return "<tr><td>" + escapeHtml(row.student_name || "-") + "</td><td>" + escapeHtml(row.batch || "-") + "</td><td>" + escapeHtml(row.course || getAttendanceCourseLabel(row.course_id)) + "</td><td>" + escapeHtml(row.date || "-") + '</td><td><span class="status-badge ' + attendanceStatusClass(row.status) + '">' + escapeHtml(attendanceStatusLabel(row.status)) + "</span></td><td>" + escapeHtml(row.time || "-") + "</td></tr>";
        }).join("") : '<tr><td colspan="6" class="admin-empty">Generate a report to view rows.</td></tr>';
        renderServerPagination("attendanceReportPagination", "attendanceReport");
    }

    function getAttendanceExportRows() {
        return getSortedAttendanceReportRows().map(function (row) {
            return {
                "Student Name": row.student_name || "",
                "Batch": row.batch || "",
                "Course": row.course || getAttendanceCourseLabel(row.course_id),
                "Date": row.date || "",
                "Attendance Status": attendanceStatusLabel(row.status),
                "Time": row.time || ""
            };
        });
    }

    function exportAttendanceExcel() {
        const rows = getAttendanceExportRows();
        if (!rows.length) {
            setPanelMessage("Generate an attendance report before export.", "error");
            return;
        }
        if (window.XLSX) {
            const worksheet = window.XLSX.utils.json_to_sheet(rows);
            const workbook = window.XLSX.utils.book_new();
            window.XLSX.utils.book_append_sheet(workbook, worksheet, "Attendance");
            window.XLSX.writeFile(workbook, "attendance-report.xlsx");
            return;
        }
        downloadAttendanceCsv(rows);
    }

    function downloadAttendanceCsv(rows) {
        const headers = ["Student Name", "Batch", "Course", "Date", "Attendance Status", "Time"];
        const csv = [headers.join(",")].concat(rows.map(function (row) {
            return headers.map(function (header) {
                return '"' + String(row[header] || "").replace(/"/g, '""') + '"';
            }).join(",");
        })).join("\n");
        const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
        const link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = "attendance-report.csv";
        link.click();
        URL.revokeObjectURL(link.href);
    }

    function exportAttendancePdf() {
        printAttendanceReport();
    }

    function printAttendanceReport() {
        const rows = getAttendanceExportRows();
        if (!rows.length) {
            setPanelMessage("Generate an attendance report before printing.", "error");
            return;
        }
        const body = rows.map(function (row) {
            return "<tr><td>" + escapeHtml(row["Student Name"]) + "</td><td>" + escapeHtml(row.Batch) + "</td><td>" + escapeHtml(row.Course) + "</td><td>" + escapeHtml(row.Date) + "</td><td>" + escapeHtml(row["Attendance Status"]) + "</td><td>" + escapeHtml(row.Time) + "</td></tr>";
        }).join("");
        const printWindow = window.open("", "_blank");
        if (!printWindow) {
            setPanelMessage("Allow popups to export PDF or print.", "error");
            return;
        }
        printWindow.document.write("<!doctype html><html><head><title>Attendance Report</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#111827}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #d1d5db;padding:8px;text-align:left}th{background:#f3f4f6}h1{margin:0 0 8px}</style></head><body><h1>Attendance Report</h1><table><thead><tr><th>Student Name</th><th>Batch</th><th>Course</th><th>Date</th><th>Attendance Status</th><th>Time</th></tr></thead><tbody>" + body + "</tbody></table><script>window.onload=function(){window.print();};<\/script></body></html>");
        printWindow.document.close();
    }
    async function refreshAll() {
        await loadCourses();
        batchesCache = await fetchOptionalTable(DB.batches.table, { columns: "id, course_id, batch_name, timing, status", orderBy: DB.batches.name, ascending: true });
        loadedAdminTables.batches = true;
        studentsCache = await fetchStudents();
        feesCache = await fetchAdminPage("/api/admin/fees", "payments", {});
        try {
            emisCache = await fetchAdminPage("/api/admin/emis", "emi", {});
        } catch (error) {
            console.error("Initial EMI loading failed", error);
            emisCache = [];
            const feeBody = document.getElementById("feeDueTableBody");
            if (feeBody) feeBody.innerHTML = '<tr><td colspan="8" class="admin-empty admin-error">' + escapeHtml(error.message || "Could not load EMI records.") + '</td></tr>';
        }
        paymentsCache = [];
        try {
            await loadMaterialManagerRows();
        } catch (error) {
            console.error("R2 study material preload failed", error);
            notesCache = [];
            materialCoursesCache = [];
        }
        announcementsCache = await fetchAdminPage("/api/admin/announcements", "announcements", {
            search: getValue("announcementSearchInput")
        });
        globalStatsCache = await fetchDashboardStats(false);
        dashboardStatsCache = getValue("dashboardCourseFilter") ? await fetchDashboardStats(true) : globalStatsCache;
        loadedAdminTables.payments = true;
        loadedAdminTables.material = true;
        loadedAdminTables.announcements = true;
        updateBatchControls();
        updateBatchFilter();
        await applyStudentFilter(false);
        renderEmis();
        renderDashboard();
        renderFeeManagement();
        renderBatches();
        await renderReports();
        renderMaterials();
        renderAnnouncementsAdmin();
        updateAttendanceControls();
    }

    function setupAdmissionDefaults() {
        currentAdmissionStep = 1;
        setValue("newStudentId", generateStudentId());
        setBatchSelectOptions("newBatch", "", "Select course first", false);
        setValue("newAdmissionDate", getTodayDateString());
        setValue("newAccountStatus", "active");
        setValue("newTotalFee", "");
        setValue("newAdmissionFee", "");
        updateRemainingFee();
        renderAdmissionEmis([], false);
        renderAdmissionWizard();
    }

    function addManualEmiRow() {
        const current = readManualEmis();
        current.push({ emi_number: current.length + 1, amount: 0, due_date: "", status: "pending" });
        renderAdmissionEmis(current, true);
    }

    function validateAdmissionStep(step) {
        const panel = document.querySelector('[data-admission-step-panel="' + step + '"]');
        if (!panel) {
            return true;
        }
        const fields = panel.querySelectorAll("input, select, textarea");
        for (let index = 0; index < fields.length; index += 1) {
            if (!fields[index].checkValidity()) {
                fields[index].reportValidity();
                return false;
            }
        }
        return true;
    }

    function renderAdmissionWizard() {
        document.querySelectorAll("[data-admission-step-panel]").forEach(function (panel) {
            panel.hidden = String(panel.getAttribute("data-admission-step-panel")) !== String(currentAdmissionStep);
        });
        document.querySelectorAll("[data-admission-step-nav]").forEach(function (nav) {
            nav.hidden = String(nav.getAttribute("data-admission-step-nav")) !== String(currentAdmissionStep);
        });
        document.querySelectorAll("[data-admission-step-indicator]").forEach(function (stepNode) {
            const stepNumber = Number(stepNode.getAttribute("data-admission-step-indicator"));
            stepNode.classList.toggle("active", stepNumber === currentAdmissionStep);
            stepNode.classList.toggle("complete", stepNumber < currentAdmissionStep);
        });
    }

    function setAdmissionStep(step) {
        currentAdmissionStep = Math.max(1, Math.min(4, Number(step) || 1));
        renderAdmissionWizard();
    }

    function bindEvents() {
        const enquiryConfigForm = document.getElementById("enquiryFormConfigForm");
        if (enquiryConfigForm) {
            enquiryConfigForm.addEventListener("submit", saveEnquiryFormConfig);
            loadEnquiryFormConfig().catch(function (error) {
                console.error("Enquiry form configuration loading failed", error);
                enquiryFormState.fields = DEFAULT_ENQUIRY_FIELDS.map(function (field) { return Object.assign({}, field, { options: (field.options || []).slice() }); });
                renderEnquiryBuilder();
                setPanelMessage("Could not load saved enquiry settings: " + (error.message || "network or permission error") + ". Default fields are shown and have not been saved.", "error");
            });
        }
        ["feeDueSearchInput", "feeDueTypeFilter"].forEach(function (id) { var field = document.getElementById(id); if (field) field.addEventListener("input", renderFeeManagement); field && field.addEventListener("change", renderFeeManagement); });
        var refreshFeeDueBtn = document.getElementById("refreshFeeDueBtn"); if (refreshFeeDueBtn) refreshFeeDueBtn.addEventListener("click", loadFeeManagementRecords);
        var feeSectionButton = document.querySelector('[data-admin-section-target="fees"]'); if (feeSectionButton) feeSectionButton.addEventListener("click", loadFeeManagementRecords);
        ["enquiryConfigTitle", "enquiryConfigDescription"].forEach(function (id) { var field = document.getElementById(id); if (field) field.addEventListener("input", function () { syncEnquiryFormState(); renderEnquiryPreview(); }); });
        var activeToggle = document.getElementById("enquiryConfigActive"); if (activeToggle) activeToggle.addEventListener("change", function () { syncEnquiryFormState(); var label = document.getElementById("enquiryConfigActiveLabel"); if (label) label.textContent = activeToggle.checked ? "Active" : "Inactive"; renderEnquiryPreview(); });
        var allCoursesToggle = document.getElementById("enquiryConfigAllCourses"); if (allCoursesToggle) allCoursesToggle.addEventListener("change", function () { syncEnquiryFormState(); renderEnquiryCourses(); });
        var courseChecklist = document.getElementById("enquiryCourseChecklist"); if (courseChecklist) courseChecklist.addEventListener("change", function () { syncEnquiryFormState(); updateEnquiryCourseCount(); renderEnquiryPreview(); });
        var selectAllCourses = document.getElementById("enquiryCoursesSelectAll"); if (selectAllCourses) selectAllCourses.addEventListener("change", function () { courseChecklist.querySelectorAll("input").forEach(function (input) { input.checked = selectAllCourses.checked; }); syncEnquiryFormState(); updateEnquiryCourseCount(); });
        var clearCourses = document.getElementById("enquiryCoursesClearAll"); if (clearCourses) clearCourses.addEventListener("click", function () { courseChecklist.querySelectorAll("input").forEach(function (input) { input.checked = false; }); if (selectAllCourses) selectAllCourses.checked = false; syncEnquiryFormState(); updateEnquiryCourseCount(); });
        var addField = document.getElementById("enquiryAddFieldBtn"); if (addField) addField.addEventListener("click", function () { openEnquiryFieldModal(""); });
        var fieldForm = document.getElementById("enquiryFieldForm"); if (fieldForm) fieldForm.addEventListener("submit", saveEnquiryField);
        var fieldType = document.getElementById("enquiryFieldType"); if (fieldType) fieldType.addEventListener("change", updateEnquiryOptionsVisibility);
        var closeField = document.getElementById("closeEnquiryFieldModal"); if (closeField) closeField.addEventListener("click", function () { document.getElementById("enquiryFieldModal").hidden = true; });
        var fieldsBuilder = document.getElementById("enquiryFieldsBuilder"); if (fieldsBuilder) { fieldsBuilder.addEventListener("click", function (event) { var edit = event.target.closest("[data-enquiry-edit]"), del = event.target.closest("[data-enquiry-delete]"), req = event.target.closest("[data-enquiry-required]"), vis = event.target.closest("[data-enquiry-visible]"); if (edit) openEnquiryFieldModal(edit.dataset.enquiryEdit); if (del) { enquiryFormState.fields.splice(Number(del.dataset.enquiryDelete), 1); renderEnquiryFields(); } if (req) { enquiryFormState.fields[Number(req.dataset.enquiryRequired)].required = !enquiryFormState.fields[Number(req.dataset.enquiryRequired)].required; renderEnquiryFields(); } if (vis) { enquiryFormState.fields[Number(vis.dataset.enquiryVisible)].visible = !enquiryFormState.fields[Number(vis.dataset.enquiryVisible)].visible; renderEnquiryFields(); } }); fieldsBuilder.addEventListener("change", function (event) { var select = event.target.closest("[data-enquiry-type]"); if (select) { enquiryFormState.fields[Number(select.dataset.enquiryType)].type = select.value; renderEnquiryPreview(); } }); fieldsBuilder.addEventListener("dragstart", function (event) { var row = event.target.closest("[data-enquiry-field-index]"); if (row) enquiryDraggedIndex = Number(row.dataset.enquiryFieldIndex); }); fieldsBuilder.addEventListener("dragover", function (event) { if (event.target.closest("[data-enquiry-field-index]")) event.preventDefault(); }); fieldsBuilder.addEventListener("drop", function (event) { event.preventDefault(); var row = event.target.closest("[data-enquiry-field-index]"); if (!row || enquiryDraggedIndex == null) return; var targetIndex = Number(row.dataset.enquiryFieldIndex), moved = enquiryFormState.fields.splice(enquiryDraggedIndex, 1)[0]; enquiryFormState.fields.splice(targetIndex, 0, moved); enquiryDraggedIndex = null; renderEnquiryFields(); }); }
        const addForm = document.getElementById("addStudentForm");
        const editForm = document.getElementById("editStudentForm");
        const deleteForm = document.getElementById("deleteStudentForm");
        if (addForm) {
            addForm.addEventListener("submit", addStudent);
            addForm.addEventListener("invalid", function (event) {
                console.warn("Admission form invalid field", {
                    id: event.target.id,
                    name: event.target.name,
                    value: event.target.value,
                    validationMessage: event.target.validationMessage
                });
                setPanelMessage(event.target.validationMessage || "Please complete the highlighted admission field.", "error");
            }, true);
        }
        if (editForm) editForm.addEventListener("submit", updateStudent);
        if (deleteForm) deleteForm.addEventListener("submit", deleteStudent);

        ["newTotalFee", "newAdmissionFee"].forEach(function (id) {
            const field = document.getElementById(id);
            if (field) field.addEventListener("input", updateRemainingFee);
        });
        const newStudentCourse = document.getElementById("newStudentCourse");
        if (newStudentCourse) newStudentCourse.addEventListener("change", function () {
            setAdditionalCourseOptions("newStudentAdditionalCourses", getSelectedAdditionalCourseIds("newStudentAdditionalCourses"), getSelectedCourseIdFromStudentSelect("newStudentCourse"));
            setBatchSelectOptions("newBatch", getSelectedCourseIdFromStudentSelect("newStudentCourse"), "Select batch", false);
        });
        const editStudentCourse = document.getElementById("editStudentCourse");
        if (editStudentCourse) editStudentCourse.addEventListener("change", function () {
            setAdditionalCourseOptions("editStudentAdditionalCourses", getSelectedAdditionalCourseIds("editStudentAdditionalCourses"), getSelectedCourseIdFromStudentSelect("editStudentCourse"));
            setBatchSelectOptions("editBatch", getSelectedCourseIdFromStudentSelect("editStudentCourse"), "Select batch", false, null, false);
        });
        document.getElementById("previewAutoEmiBtn").addEventListener("click", function () {
            try {
                renderAdmissionEmis(buildAutoEmis(), false);
            } catch (error) {
                setPanelMessage(error.message, "error");
            }
        });
        document.getElementById("addManualEmiBtn").addEventListener("click", addManualEmiRow);
        document.getElementById("admissionEmiBody").addEventListener("click", function (event) {
            if (event.target.closest("[data-remove-emi]")) {
                event.target.closest("tr").remove();
            }
        });
        document.querySelectorAll("[data-emi-mode]").forEach(function (button) {
            button.addEventListener("click", function () {
                emiMode = button.getAttribute("data-emi-mode");
                document.querySelectorAll("[data-emi-mode]").forEach(function (tab) { tab.classList.toggle("active", tab === button); });
                document.getElementById("autoEmiPanel").hidden = emiMode !== "auto";
                document.getElementById("manualEmiPanel").hidden = emiMode !== "manual";
                renderAdmissionEmis([], emiMode === "manual");
            });
        });
        document.addEventListener("click", function (event) {
            const sectionTarget = event.target.closest("[data-admin-section-target]");
            if (sectionTarget) showAdminSection(sectionTarget.getAttribute("data-admin-section-target"));
            const view = event.target.closest("[data-view-student]");
            if (view) renderProfile(view.getAttribute("data-view-student"));
            const viewApproved = event.target.closest("[data-view-approved-student]");
            if (viewApproved) openApprovedStudentDetails(viewApproved.getAttribute("data-view-approved-student"));
            const edit = event.target.closest("[data-edit-student]");
            if (edit) {
                fillEditForm(getStudentById(edit.getAttribute("data-edit-student")));
                document.getElementById("editStudentCard").scrollIntoView({ behavior: "smooth", block: "start" });
            }
            const disable = event.target.closest("[data-disable-student]");
            if (disable) disableStudent(disable.getAttribute("data-disable-student"));
            const pay = event.target.closest("[data-pay-emi]");
            if (pay) markEmiPaid(pay.getAttribute("data-pay-student"), pay.getAttribute("data-pay-emi"));
            const pageButton = event.target.closest("[data-pagination-key]");
            if (pageButton) {
                paginationState[pageButton.getAttribute("data-pagination-key")] = Number(pageButton.getAttribute("data-pagination-page")) || 1;
                if (pageButton.getAttribute("data-pagination-key") === "students") applyStudentFilter(false);
                if (pageButton.getAttribute("data-pagination-key") === "emi") loadEmiPage(false);
                if (pageButton.getAttribute("data-pagination-key") === "bulk") renderBulkRows();
                if (pageButton.getAttribute("data-pagination-key") === "material") renderMaterials();
                if (pageButton.getAttribute("data-pagination-key") === "announcements") ensureAnnouncementsLoaded(true);
                if (pageButton.getAttribute("data-pagination-key") === "enquiries") loadEnquiries(false);
                if (pageButton.getAttribute("data-pagination-key") === "approvedStudents") loadApprovedStudents(false);
                if (pageButton.getAttribute("data-pagination-key") === "reports") renderReports();
                if (pageButton.getAttribute("data-pagination-key") === "attendanceReport") loadAttendanceReport();
                return;
            }
            const pageSize = event.target.closest("[data-pagination-size]");
            if (pageSize) {
                const key = pageSize.getAttribute("data-pagination-size");
                PAGE_SIZES[key] = Number(pageSize.value) || PAGE_SIZES[key] || 10;
                paginationState[key] = 1;
                if (key === "students") applyStudentFilter(false);
                if (key === "emi") loadEmiPage(false);
                if (key === "announcements") ensureAnnouncementsLoaded(true);
                if (key === "enquiries") loadEnquiries(false);
                if (key === "approvedStudents") loadApprovedStudents(false);
                if (key === "reports") renderReports();
                if (key === "attendanceReport") loadAttendanceReport();
                if (key === "material") renderMaterials();
            }
            const previewMaterialButton = event.target.closest("[data-preview-material]");
            if (previewMaterialButton) previewMaterial(previewMaterialButton.getAttribute("data-preview-material"));
            const editMaterialButton = event.target.closest("[data-edit-material]");
            if (editMaterialButton) editMaterial(editMaterialButton.getAttribute("data-edit-material"));
            const moveMaterialSubjectButton = event.target.closest("[data-move-material-subject]");
            if (moveMaterialSubjectButton) moveMaterialSubject(moveMaterialSubjectButton.getAttribute("data-move-material-subject"));
            const editMaterialCoursesButton = event.target.closest("[data-edit-material-courses]");
            if (editMaterialCoursesButton) editMaterialCourses(editMaterialCoursesButton.getAttribute("data-edit-material-courses"));
            const removeMaterialCourseButton = event.target.closest("[data-remove-material-course]");
            if (removeMaterialCourseButton) removeMaterialCourse(removeMaterialCourseButton.getAttribute("data-remove-material-course"));
            const replaceMaterialButton = event.target.closest("[data-replace-material]");
            if (replaceMaterialButton) replaceMaterial(replaceMaterialButton.getAttribute("data-replace-material"));
            const copyR2LinkButton = event.target.closest("[data-copy-r2-link]");
            if (copyR2LinkButton) copyMaterialR2Link(copyR2LinkButton.getAttribute("data-copy-r2-link"));
            const deleteMaterialButton = event.target.closest("[data-delete-material]");
            if (deleteMaterialButton) deleteMaterial(deleteMaterialButton.getAttribute("data-delete-material"));
            const editCourseButton = event.target.closest("[data-edit-course]");
            if (editCourseButton) fillCourseForm(editCourseButton.getAttribute("data-edit-course"));
            const deleteCourseButton = event.target.closest("[data-delete-course]");
            if (deleteCourseButton) deleteCourse(deleteCourseButton.getAttribute("data-delete-course"));
            const editAnnouncementButton = event.target.closest("[data-edit-announcement]");
            if (editAnnouncementButton) fillAnnouncementForm(editAnnouncementButton.getAttribute("data-edit-announcement"));
            const toggleAnnouncementButton = event.target.closest("[data-toggle-announcement-pin]");
            if (toggleAnnouncementButton) toggleAnnouncementPin(toggleAnnouncementButton.getAttribute("data-toggle-announcement-pin"));
            const deleteAnnouncementButton = event.target.closest("[data-delete-announcement]");
            if (deleteAnnouncementButton) deleteAnnouncement(deleteAnnouncementButton.getAttribute("data-delete-announcement"));
            const viewEnquiryButton = event.target.closest("[data-view-enquiry]");
            if (viewEnquiryButton) openEnquiryDetails(viewEnquiryButton.getAttribute("data-view-enquiry"));
            const acceptApplicationButton = event.target.closest("[data-accept-application]");
            if (acceptApplicationButton) openApprovalModal(acceptApplicationButton.getAttribute("data-accept-application"));
            const rejectApplicationButton = event.target.closest("[data-reject-application]");
            if (rejectApplicationButton) openRejectionModal(rejectApplicationButton.getAttribute("data-reject-application"));
            const enquiryTab = event.target.closest("[data-enquiry-tab]");
            if (enquiryTab) {
                const tabType = enquiryTab.getAttribute("data-enquiry-tab") || "";
                setValue("enquiryTypeFilter", tabType);
                setValue("enquiryStatusFilter", tabType === "course_admission" ? "pending" : (tabType === "general_enquiry" ? "new" : ""));
                loadEnquiries(true);
            }
            const closeModalButton = event.target.closest("[data-close-modal]");
            if (closeModalButton) closeModal(closeModalButton.getAttribute("data-close-modal"));
            const viewCourseButton = event.target.closest("[data-view-course]");
            if (viewCourseButton) {
                showAdminSection("courses");
                fillCourseForm(viewCourseButton.getAttribute("data-view-course"));
            }
            const convertEnquiryButton = event.target.closest("[data-convert-enquiry]");
            if (convertEnquiryButton) {
                const enquiry = enquiriesCache.find(function (item) {
                    return String(item.id) === String(convertEnquiryButton.getAttribute("data-convert-enquiry"));
                });
                if (enquiry) prefillAdmissionFromEnquiry(enquiry);
            }
            const viewBatchButton = event.target.closest("[data-view-batch]");
            if (viewBatchButton) openBatchDetails(viewBatchButton.getAttribute("data-view-batch"));
            const editBatchButton = event.target.closest("[data-edit-batch]");
            if (editBatchButton) fillBatchForm(editBatchButton.getAttribute("data-edit-batch"));
            const toggleBatchButton = event.target.closest("[data-toggle-batch]");
            if (toggleBatchButton) toggleBatchStatus(toggleBatchButton.getAttribute("data-toggle-batch"));
            const deleteBatchButton = event.target.closest("[data-delete-batch]");
            if (deleteBatchButton) deleteBatch(deleteBatchButton.getAttribute("data-delete-batch"));
            const attendanceSortHeader = event.target.closest("[data-attendance-sort]");
            if (attendanceSortHeader) {
                const key = attendanceSortHeader.getAttribute("data-attendance-sort");
                const current = window.__attendanceReportSort || { key: "date", direction: "desc" };
                window.__attendanceReportSort = {
                    key: key,
                    direction: current.key === key && current.direction === "asc" ? "desc" : "asc"
                };
                renderAttendanceReport();
            }
        });
        document.addEventListener("change", function (event) {
            const pageSize = event.target.closest("[data-pagination-size]");
            if (!pageSize) return;
            const key = pageSize.getAttribute("data-pagination-size");
            PAGE_SIZES[key] = Number(pageSize.value) || PAGE_SIZES[key] || 10;
            paginationState[key] = 1;
            if (key === "students") applyStudentFilter(false);
            if (key === "emi") loadEmiPage(false);
            if (key === "announcements") ensureAnnouncementsLoaded(true);
            if (key === "enquiries") loadEnquiries(false);
            if (key === "approvedStudents") loadApprovedStudents(false);
            if (key === "reports") renderReports();
            if (key === "attendanceReport") loadAttendanceReport();
            if (key === "material") renderMaterials();
        });
        document.getElementById("adminMenuBtn").addEventListener("click", function () {
            if (window.innerWidth <= 1024) {
                document.body.classList.toggle("admin-sidebar-open");
                return;
            }
            document.body.classList.toggle("admin-sidebar-collapsed");
        });
        document.getElementById("addEditEmiBtn").addEventListener("click", addEditEmi);
        document.getElementById("editEmiTableBody").addEventListener("change", function (event) {
            const row = event.target.closest("[data-edit-emi-row]");
            if (row) updateEditEmi(row);
        });
        document.getElementById("editEmiTableBody").addEventListener("click", function (event) {
            const button = event.target.closest("[data-delete-edit-emi]");
            if (button) deleteEditEmi(button.getAttribute("data-delete-emi-student"), button.getAttribute("data-delete-edit-emi"));
        });
        document.getElementById("clearEditStudentBtn").addEventListener("click", clearEditForm);
        document.getElementById("closeProfileBtn").addEventListener("click", function () {
            document.getElementById("studentProfileCard").hidden = true;
        });
        const closeEnquiry = document.getElementById("closeEnquiryDetailsBtn");
        if (closeEnquiry) closeEnquiry.addEventListener("click", function () {
            document.getElementById("enquiryDetailsCard").hidden = true;
        });
        const enquiryUpdateForm = document.getElementById("enquiryUpdateForm");
        if (enquiryUpdateForm) enquiryUpdateForm.addEventListener("submit", saveEnquiryUpdate);
        ["enquirySearchInput", "enquiryStatusFilter", "enquiryTypeFilter", "enquiryCourseFilter", "enquiryDateFromFilter", "enquiryDateToFilter", "enquirySortFilter"].forEach(function (id) {
            const field = document.getElementById(id);
            if (field) {
                field.addEventListener("input", function () { loadEnquiries(true); });
                field.addEventListener("change", function () { loadEnquiries(true); });
            }
        });
        ["approvedStudentSearchInput", "approvedStudentCourseFilter", "approvedStudentStatusFilter", "approvedStudentDateFromFilter", "approvedStudentDateToFilter", "approvedStudentSortFilter"].forEach(function (id) {
            const field = document.getElementById(id);
            if (field) {
                field.addEventListener("input", function () { loadApprovedStudents(true); });
                field.addEventListener("change", function () { loadApprovedStudents(true); });
            }
        });
        const approvalForm = document.getElementById("approvalForm");
        if (approvalForm) approvalForm.addEventListener("submit", submitApprovalForm);
        const rejectionForm = document.getElementById("rejectionForm");
        if (rejectionForm) rejectionForm.addEventListener("submit", submitRejectionForm);
        const regenerateId = document.getElementById("regenerateApprovalIdBtn");
        if (regenerateId) regenerateId.addEventListener("click", function () { setValue("approvalStudentId", generateStudentId()); });
        const regeneratePassword = document.getElementById("regenerateApprovalPasswordBtn");
        if (regeneratePassword) regeneratePassword.addEventListener("click", function () { setValue("approvalTemporaryPassword", generateTemporaryPassword()); });
        const rejectionReasonSelect = document.getElementById("rejectionReasonSelect");
        if (rejectionReasonSelect) rejectionReasonSelect.addEventListener("change", function () {
            const wrap = document.getElementById("rejectionOtherWrap");
            if (wrap) wrap.hidden = getValue("rejectionReasonSelect") !== "Other";
        });
        ["studentSearchInput", "studentCourseFilter", "studentBatchFilter", "studentStatusFilter"].forEach(function (id) {
            document.getElementById(id).addEventListener("input", applyStudentFilter);
            document.getElementById(id).addEventListener("change", applyStudentFilter);
        });
        const studentCourseFilter = document.getElementById("studentCourseFilter");
        if (studentCourseFilter) studentCourseFilter.addEventListener("change", function () {
            updateBatchFilter();
            applyStudentFilter();
        });
        document.getElementById("dashboardCourseFilter").addEventListener("change", refreshDashboardStats);
        document.getElementById("emiSearchInput").addEventListener("input", function () {
            paginationState.emi = 1;
            loadEmiPage(false);
        });
        document.getElementById("validateImportBtn").addEventListener("click", validateBulkImport);
        document.getElementById("importStudentsBtn").addEventListener("click", importBulkStudents);
        document.getElementById("downloadSampleCsvBtn").addEventListener("click", downloadSampleCsv);
        document.getElementById("downloadSampleExcelBtn").addEventListener("click", downloadSampleExcel);
        document.getElementById("bulkSearchInput").addEventListener("input", function () {
            paginationState.bulk = 1;
            renderBulkRows();
        });
        document.getElementById("exportStudentsCsvBtn").addEventListener("click", exportStudentsCsv);
        document.getElementById("exportStudentsExcelBtn").addEventListener("click", exportStudentsExcel);
        document.getElementById("adminGlobalSearch").addEventListener("input", function () {
            setValue("studentSearchInput", getValue("adminGlobalSearch"));
            showAdminSection("students");
            applyStudentFilter();
        });
        const materialForm = document.getElementById("materialUploadForm");
        if (materialForm) materialForm.addEventListener("submit", uploadStudyMaterial);
        const materialFileInput = document.getElementById("materialFileInput");
        const materialFolderInput = document.getElementById("materialFolderInput");
        const selectMaterialFilesButton = document.getElementById("selectMaterialFilesBtn");
        const selectMaterialFolderButton = document.getElementById("selectMaterialFolderBtn");
        const materialDropzone = document.getElementById("materialDropzone");
        const retryFailedMaterialButton = document.getElementById("retryFailedMaterialBtn");
        const cancelMaterialUploadButton = document.getElementById("cancelMaterialUploadBtn");
        if (selectMaterialFilesButton && materialFileInput) selectMaterialFilesButton.addEventListener("click", function () { materialFileInput.click(); });
        if (selectMaterialFolderButton && materialFolderInput) selectMaterialFolderButton.addEventListener("click", function () { materialFolderInput.click(); });
        if (materialFileInput) materialFileInput.addEventListener("change", function () { addMaterialFiles(materialFileInput.files); });
        if (materialFolderInput) materialFolderInput.addEventListener("change", function () { addMaterialFiles(materialFolderInput.files); });
        if (retryFailedMaterialButton && materialForm) retryFailedMaterialButton.addEventListener("click", function () { materialForm.requestSubmit(); });
        if (cancelMaterialUploadButton) cancelMaterialUploadButton.addEventListener("click", cancelMaterialUploads);
        if (materialDropzone) {
            ["dragenter", "dragover"].forEach(function (type) {
                materialDropzone.addEventListener(type, function (event) {
                    event.preventDefault();
                    materialDropzone.classList.add("is-dragging");
                });
            });
            ["dragleave", "drop"].forEach(function (type) {
                materialDropzone.addEventListener(type, function (event) {
                    event.preventDefault();
                    materialDropzone.classList.remove("is-dragging");
                });
            });
            materialDropzone.addEventListener("drop", function (event) {
                addMaterialFiles(event.dataTransfer ? event.dataTransfer.files : []);
            });
        }
        const courseForm = document.getElementById("courseForm");
        if (courseForm) courseForm.addEventListener("submit", saveCourse);
        const clearCourseButton = document.getElementById("clearCourseFormBtn");
        if (clearCourseButton) clearCourseButton.addEventListener("click", clearCourseForm);
        const courseSearchInput = document.getElementById("courseSearchInput");
        if (courseSearchInput) courseSearchInput.addEventListener("input", renderCourses);
        const batchForm = document.getElementById("batchForm");
        if (batchForm) batchForm.addEventListener("submit", saveBatch);
        const clearBatchFormButton = document.getElementById("clearBatchFormBtn");
        if (clearBatchFormButton) clearBatchFormButton.addEventListener("click", clearBatchForm);
        ["batchSearchInput", "batchCourseFilter", "batchStatusFilter"].forEach(function (id) {
            const field = document.getElementById(id);
            if (!field) return;
            field.addEventListener("input", renderBatches);
            field.addEventListener("change", renderBatches);
        });
        const batchStudentSearchInput = document.getElementById("batchStudentSearchInput");
        if (batchStudentSearchInput) batchStudentSearchInput.addEventListener("input", renderBatchDetails);
        const closeBatchDetailsButton = document.getElementById("closeBatchDetailsBtn");
        if (closeBatchDetailsButton) closeBatchDetailsButton.addEventListener("click", function () {
            activeBatchDetailsId = "";
            const card = document.getElementById("batchDetailsCard");
            if (card) card.hidden = true;
        });
        const batchSelectAllStudents = document.getElementById("batchSelectAllStudents");
        if (batchSelectAllStudents) batchSelectAllStudents.addEventListener("change", function () {
            document.querySelectorAll('[name="batchStudentSelect"]').forEach(function (input) {
                input.checked = batchSelectAllStudents.checked;
            });
        });
        const transferBatchButton = document.getElementById("transferBatchBtn");
        if (transferBatchButton) transferBatchButton.addEventListener("click", transferSelectedStudents);
        const reportCourseFilter = document.getElementById("reportCourseFilter");
        if (reportCourseFilter) reportCourseFilter.addEventListener("change", function () {
            setBatchSelectOptions("reportBatchFilter", getValue("reportCourseFilter"), "All Batches", true, null, false);
            renderReports();
        });
        const reportBatchFilter = document.getElementById("reportBatchFilter");
        if (reportBatchFilter) reportBatchFilter.addEventListener("change", renderReports);
        const generateReportsButton = document.getElementById("generateReportsBtn");
        if (generateReportsButton) generateReportsButton.addEventListener("click", renderReports);
        const announcementForm = document.getElementById("announcementForm");
        if (announcementForm) announcementForm.addEventListener("submit", saveAnnouncement);
        const clearAnnouncementButton = document.getElementById("clearAnnouncementFormBtn");
        if (clearAnnouncementButton) clearAnnouncementButton.addEventListener("click", clearAnnouncementForm);
        const announcementSearchInput = document.getElementById("announcementSearchInput");
        if (announcementSearchInput) announcementSearchInput.addEventListener("input", function () {
            paginationState.announcements = 1;
            ensureAnnouncementsLoaded(true);
        });
        const announcementAllCoursesInput = document.getElementById("announcementAllCoursesInput");
        if (announcementAllCoursesInput) announcementAllCoursesInput.addEventListener("change", setAnnouncementAllCoursesState);
        const attendanceStartForm = document.getElementById("attendanceStartForm");
        if (attendanceStartForm) attendanceStartForm.addEventListener("submit", startAttendance);
        const attendanceCourseInput = document.getElementById("attendanceCourseInput");
        if (attendanceCourseInput) attendanceCourseInput.addEventListener("change", function () {
            loadAttendanceBatchesFor("attendanceCourseInput", "attendanceBatchInput", true);
        });
        const attendanceEditCourseFilter = document.getElementById("attendanceEditCourseFilter");
        if (attendanceEditCourseFilter) attendanceEditCourseFilter.addEventListener("change", function () {
            loadAttendanceBatchesFor("attendanceEditCourseFilter", "attendanceEditBatchFilter", true);
        });
        const attendanceReportCourseFilter = document.getElementById("attendanceReportCourseFilter");
        if (attendanceReportCourseFilter) attendanceReportCourseFilter.addEventListener("change", function () {
            loadAttendanceBatchesFor("attendanceReportCourseFilter", "attendanceReportBatchFilter", false);
        });
        const attendanceEditLoadButton = document.getElementById("attendanceEditLoadBtn");
        if (attendanceEditLoadButton) attendanceEditLoadButton.addEventListener("click", loadAttendanceEdit);
        const attendanceReportGenerateButton = document.getElementById("attendanceReportGenerateBtn");
        if (attendanceReportGenerateButton) attendanceReportGenerateButton.addEventListener("click", loadAttendanceReport);
        const attendanceLiveTable = document.getElementById("attendanceLiveTableBody");
        if (attendanceLiveTable) attendanceLiveTable.addEventListener("change", function (event) {
            const select = event.target.closest("[data-attendance-student]");
            if (select && select.value) {
                const targetId = select.getAttribute("data-attendance-target") || "attendanceLiveTableBody";
                markAttendance(select.getAttribute("data-attendance-session"), select.getAttribute("data-attendance-student"), select.value, getAttendanceRowRemark(select.getAttribute("data-attendance-student"), select.getAttribute("data-attendance-session"), targetId), targetId);
            }
        });
        const attendanceEditTable = document.getElementById("attendanceEditTableBody");
        if (attendanceEditTable) attendanceEditTable.addEventListener("change", function (event) {
            const select = event.target.closest("[data-attendance-student]");
            if (select && select.value) {
                const targetId = select.getAttribute("data-attendance-target") || "attendanceEditTableBody";
                markAttendance(select.getAttribute("data-attendance-session"), select.getAttribute("data-attendance-student"), select.value, getAttendanceRowRemark(select.getAttribute("data-attendance-student"), select.getAttribute("data-attendance-session"), targetId), targetId);
            }
        });
        const exportAttendanceExcelButton = document.getElementById("exportAttendanceExcelBtn");
        if (exportAttendanceExcelButton) exportAttendanceExcelButton.addEventListener("click", exportAttendanceExcel);
        const exportAttendancePdfButton = document.getElementById("exportAttendancePdfBtn");
        if (exportAttendancePdfButton) exportAttendancePdfButton.addEventListener("click", exportAttendancePdf);
        const printAttendanceReportButton = document.getElementById("printAttendanceReportBtn");
        if (printAttendanceReportButton) printAttendanceReportButton.addEventListener("click", printAttendanceReport);
        document.querySelectorAll("[data-announcement-command]").forEach(function (button) {
            button.addEventListener("click", function () {
                document.execCommand(button.getAttribute("data-announcement-command"), false, null);
                const editor = document.getElementById("announcementContentInput");
                if (editor) editor.focus();
            });
        });
        const announcementLinkButton = document.querySelector("[data-announcement-link]");
        if (announcementLinkButton) {
            announcementLinkButton.addEventListener("click", function () {
                const url = window.prompt("Paste link URL");
                if (url) document.execCommand("createLink", false, url);
            });
        }
        ["materialSearchInput", "materialCourseFilter", "materialSubjectFilter", "materialDateFilter"].forEach(function (id) {
            const field = document.getElementById(id);
            if (!field) return;
            field.addEventListener("input", function () {
                paginationState.material = 1;
                renderMaterials();
            });
            field.addEventListener("change", function () {
                paginationState.material = 1;
                renderMaterials();
            });
        });
        document.querySelectorAll("[data-admission-next]").forEach(function (button) {
            button.addEventListener("click", function () {
                if (!validateAdmissionStep(currentAdmissionStep)) {
                    return;
                }
                setAdmissionStep(button.getAttribute("data-admission-next"));
            });
        });
        document.querySelectorAll("[data-admission-prev]").forEach(function (button) {
            button.addEventListener("click", function () {
                setAdmissionStep(button.getAttribute("data-admission-prev"));
            });
        });
        document.addEventListener("visibilitychange", handleAdminVisibilityChange);
        window.addEventListener("pagehide", stopAttendanceRuntime);
    }

    document.addEventListener("DOMContentLoaded", async function () {
        try {
            await window.VinayakAuth.initProtectedPage({ adminOnly: true });
            initLucideIcons();
            bindEvents();
            setupAdmissionDefaults();
            renderAdmissionWizard();
            await refreshAll();
            initLucideIcons();
        } catch (error) {
            console.error("Admin panel init failed", error);
            setPanelMessage(error.message || "Admin panel could not load.", "error");
        }
    });
}());

