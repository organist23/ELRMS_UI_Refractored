import React from 'react';
import { Pencil } from 'lucide-react';

// "Edit" action in the Approval Queue lists (opens the record's form filled in).
const EditButton = ({ onClick, disabled, title = 'Edit' }) => (
  <button
    type="button"
    className="queue-edit-btn"
    onClick={onClick}
    disabled={disabled}
    title={title}
  >
    <Pencil size={13} aria-hidden="true" />
    Edit
  </button>
);

export default EditButton;
