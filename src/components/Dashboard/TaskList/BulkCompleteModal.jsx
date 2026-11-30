import { useState } from "react";
import Modal, { Field, inputClass } from "../shared/Modal";
import Select from "../shared/Select";

/**
 * Bulk "Update" pop-up for the selected pending tasks (quick-completable work types only:
 * Existing System Edit & Update, (Complaint Report) Error Received, Meeting). The only
 * action is setting the status to Complete, which closes every selected task at once.
 */
export default function BulkCompleteModal({ count, saving, error, onClose, onConfirm }) {
  const [status, setStatus] = useState("");
  const [remarks, setRemarks] = useState("");
  const [localError, setLocalError] = useState("");

  const handleSave = () => {
    setLocalError("");
    if (status !== "Complete") {
      setLocalError('Select "Complete" to update the selected tasks.');
      return;
    }
    onConfirm({ remarks: remarks.trim() });
  };

  return (
    <Modal
      title={`Update ${count} Task${count > 1 ? "s" : ""}`}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-4 py-2 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </>
      }
    >
      <p className="sm:col-span-2 text-sm text-gray-600">
        {count} selected task{count > 1 ? "s" : ""} will be marked as per the status below.
      </p>

      <Field label="Status" required>
        <Select
          className={inputClass}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">Select</option>
          <option value="Complete">Complete</option>
        </Select>
      </Field>

      <Field full label="Remarks">
        <textarea
          className={inputClass}
          rows={2}
          value={remarks}
          onChange={(e) => setRemarks(e.target.value)}
          placeholder="Optional — applied to all selected tasks"
        />
      </Field>

      {(localError || error) && (
        <p className="text-sm text-red-600 sm:col-span-2">{localError || error}</p>
      )}
    </Modal>
  );
}
