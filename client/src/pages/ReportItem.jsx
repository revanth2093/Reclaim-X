import React, { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Camera, Lock, Sparkles, UploadCloud } from 'lucide-react';
import { api } from '../services/api.js';
import { EditorialCard } from '../components/ui/Primitives.jsx';

const CATEGORIES = [
  'electronics',
  'accessories',
  'bags',
  'documents',
  'keys',
  'wearables',
  'books',
  'other',
  'unknown',
];

const CAMPUS_LOCATIONS = [
  'NIAT Innovation Hub',
  'NIAT Central Library',
  'NIAT Cafeteria',
  'NIAT Auditorium',
  'NIAT Academic Block A',
  'NIAT Academic Block B',
  'NIAT Sports Complex',
  'NIAT Hostel Quad',
];

export default function ReportItem() {
  const [params] = useSearchParams();
  const navigate = useNavigate();

  const [type, setType] = useState(params.get('type') === 'FOUND' ? 'FOUND' : 'LOST');
  const [category, setCategory] = useState('unknown');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState(CAMPUS_LOCATIONS[0]);
  const [occurredAt, setOccurredAt] = useState(() => {
    const d = new Date(Date.now() - 2 * 60 * 60 * 1000);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [uncertaintyHours, setUncertaintyHours] = useState(3);

  const [brand, setBrand] = useState('');
  const [model, setModel] = useState('');
  const [primaryColor, setPrimaryColor] = useState('');

  // Private evidence
  const [hiddenMarks, setHiddenMarks] = useState('');
  const [serialOrIdentifierHint, setSerialOrIdentifierHint] = useState('');
  const [receiptOrProofNote, setReceiptOrProofNote] = useState('');
  const [finderSecretNotes, setFinderSecretNotes] = useState('');

  const [files, setFiles] = useState([]);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleFileChange = (e) => {
    const selected = Array.from(e.target.files || []).slice(0, 3);
    setFiles(selected);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.append('type', type);
      formData.append('category', category);
      formData.append('title', title);
      formData.append('description', description);
      formData.append('location', location);
      formData.append('occurredAt', new Date(occurredAt).toISOString());
      formData.append('occurredAtUncertaintyHours', String(uncertaintyHours));

      if (brand) formData.append('brand', brand);
      if (model) formData.append('model', model);
      if (primaryColor) formData.append('primaryColor', primaryColor);

      if (hiddenMarks) formData.append('hiddenMarks', hiddenMarks);
      if (serialOrIdentifierHint) formData.append('serialOrIdentifierHint', serialOrIdentifierHint);
      if (receiptOrProofNote) formData.append('receiptOrProofNote', receiptOrProofNote);
      if (type === 'FOUND' && finderSecretNotes) {
        formData.append('finderSecretNotes', finderSecretNotes);
      }

      for (const f of files) {
        formData.append('images', f);
      }

      const res = await api.createReport(formData);
      if (res.investigationId) {
        navigate(`/investigations/${res.investigationId}`);
      } else {
        navigate('/dashboard');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-amberburn">
          Intake &amp; Evidence Capture
        </p>
        <h1 className="mt-1 font-editorial text-3xl font-bold text-espresso">
          {type === 'LOST' ? 'Open a Lost Item Investigation' : 'Log a Found Campus Item'}
        </h1>
        <p className="mt-1 text-sm text-walnut/85">
          {type === 'LOST'
            ? 'Provide whatever clues you remember. Missing attributes trigger adaptive investigation rather than guessing.'
            : 'Uploaded photos and private marks are locked away from other claimants and used for AI analysis and finder-led ownership review.'}
        </p>
      </div>

      <EditorialCard>
        <div className="mb-6 flex rounded-xl border border-walnut/20 bg-champagne/25 p-1">
          <button
            type="button"
            onClick={() => setType('LOST')}
            className={`flex-1 rounded-lg py-2.5 text-sm font-semibold transition ${
              type === 'LOST' ? 'bg-walnut text-ivory shadow-sm' : 'text-walnut'
            }`}
          >
            I Lost Something
          </button>
          <button
            type="button"
            onClick={() => setType('FOUND')}
            className={`flex-1 rounded-lg py-2.5 text-sm font-semibold transition ${
              type === 'FOUND' ? 'bg-walnut text-ivory shadow-sm' : 'text-walnut'
            }`}
          >
            I Found Something
          </button>
        </div>

        {error && (
          <div className="mb-5 rounded-xl border border-red-800/30 bg-red-900/10 p-3.5 text-sm text-red-950">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-walnut">
                Item Title *
              </label>
              <input
                type="text"
                required
                minLength={3}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  type === 'LOST'
                    ? 'e.g., Matte Black Wireless Earbuds Case'
                    : 'e.g., Found Wireless Earbuds Case near Printer Bay'
                }
                className="w-full rounded-xl border border-walnut/25 bg-ivory px-3.5 py-2.5 text-sm focus:border-amberburn focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-walnut">
                Category
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full rounded-xl border border-walnut/25 bg-ivory px-3.5 py-2.5 text-sm capitalize focus:border-amberburn focus:outline-none"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-walnut">
                Campus Location *
              </label>
              <select
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full rounded-xl border border-walnut/25 bg-ivory px-3.5 py-2.5 text-sm focus:border-amberburn focus:outline-none"
              >
                {CAMPUS_LOCATIONS.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-walnut">
                Date &amp; Time (Local IST) *
              </label>
              <input
                type="datetime-local"
                required
                value={occurredAt}
                onChange={(e) => setOccurredAt(e.target.value)}
                className="w-full rounded-xl border border-walnut/25 bg-ivory px-3.5 py-2.5 text-sm focus:border-amberburn focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-walnut">
                Time Uncertainty Window (Hours)
              </label>
              <input
                type="number"
                min={0}
                max={168}
                value={uncertaintyHours}
                onChange={(e) => setUncertaintyHours(Number(e.target.value))}
                className="w-full rounded-xl border border-walnut/25 bg-ivory px-3.5 py-2.5 text-sm focus:border-amberburn focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-walnut">
                Description &amp; Context *
              </label>
              <textarea
                required
                minLength={8}
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe visible traits, where it was placed, or partial memories..."
                className="w-full rounded-xl border border-walnut/25 bg-ivory px-3.5 py-2.5 text-sm focus:border-amberburn focus:outline-none"
              />
            </div>
          </div>

          {/* Optional Known Attributes */}
          <div className="rounded-2xl border border-walnut/15 bg-champagne/15 p-4">
            <p className="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-walnut">
              <Sparkles className="h-3.5 w-3.5 text-amberburn" /> Known Visible Attributes (Optional)
            </p>
            <div className="grid gap-3 sm:grid-cols-3">
              <input
                type="text"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                placeholder="Brand (leave blank if unsure)"
                className="rounded-xl border border-walnut/20 bg-ivory px-3 py-2 text-sm focus:border-amberburn focus:outline-none"
              />
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="Model"
                className="rounded-xl border border-walnut/20 bg-ivory px-3 py-2 text-sm focus:border-amberburn focus:outline-none"
              />
              <input
                type="text"
                value={primaryColor}
                onChange={(e) => setPrimaryColor(e.target.value)}
                placeholder="Primary Color"
                className="rounded-xl border border-walnut/20 bg-ivory px-3 py-2 text-sm focus:border-amberburn focus:outline-none"
              />
            </div>
          </div>

          {/* Private Image Upload */}
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-walnut">
              <Camera className="h-3.5 w-3.5 text-amberburn" /> Evidence Photos (Private Storage ·
              JPEG/PNG/WebP ≤ 5MB)
            </label>
            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-walnut/25 bg-champagne/15 p-6 text-center hover:border-amberburn">
              <UploadCloud className="h-7 w-7 text-walnut" />
              <span className="mt-2 text-sm font-semibold text-espresso">
                {files.length > 0
                  ? `${files.length} image(s) ready: ${files.map((f) => f.name).join(', ')}`
                  : 'Click to attach up to 3 photos for Gemini Vision inspection'}
              </span>
              <span className="mt-1 text-xs text-walnut/75">
                Stored outside public web roots; claimants cannot access found-item photos.
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          </div>

          {/* Private Verification Details */}
          <div className="rounded-2xl border border-walnut/25 bg-walnut/5 p-4">
            <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-espresso">
              <Lock className="h-3.5 w-3.5 text-amberburn" /> Private Ownership &amp; Custody Evidence
            </p>
            <p className="mb-3 text-xs text-walnut/85">
              Excluded from public matching previews. Used only by Verification &amp; the original finder
              Arbitration. Never enter passwords, PINs, or full government ID numbers.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <input
                type="text"
                value={hiddenMarks}
                onChange={(e) => setHiddenMarks(e.target.value)}
                placeholder="Hidden marks, inside stickers, or engravings"
                className="rounded-xl border border-walnut/20 bg-ivory px-3 py-2 text-sm focus:border-amberburn focus:outline-none"
              />
              <input
                type="text"
                value={serialOrIdentifierHint}
                onChange={(e) => setSerialOrIdentifierHint(e.target.value)}
                placeholder="Partial serial / tag fragment (e.g. last 4 chars)"
                className="rounded-xl border border-walnut/20 bg-ivory px-3 py-2 text-sm focus:border-amberburn focus:outline-none"
              />
              {type === 'LOST' ? (
                <input
                  type="text"
                  value={receiptOrProofNote}
                  onChange={(e) => setReceiptOrProofNote(e.target.value)}
                  placeholder="Purchase / warranty / accessory reference"
                  className="sm:col-span-2 rounded-xl border border-walnut/20 bg-ivory px-3 py-2 text-sm focus:border-amberburn focus:outline-none"
                />
              ) : (
                <input
                  type="text"
                  value={finderSecretNotes}
                  onChange={(e) => setFinderSecretNotes(e.target.value)}
                  placeholder="Finder secret observation (e.g. contents, hidden damage)"
                  className="sm:col-span-2 rounded-xl border border-walnut/20 bg-ivory px-3 py-2 text-sm focus:border-amberburn focus:outline-none"
                />
              )}
            </div>
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="submit"
              disabled={submitting}
              className="rx-btn-primary rounded-xl px-7 py-3 text-sm font-semibold"
            >
              {submitting
                ? 'Encrypting & Launching Agents...'
                : type === 'LOST'
                ? 'Launch Autonomous Investigation'
                : 'Submit Found Item to Custody'}
            </button>
          </div>
        </form>
      </EditorialCard>
    </div>
  );
}
