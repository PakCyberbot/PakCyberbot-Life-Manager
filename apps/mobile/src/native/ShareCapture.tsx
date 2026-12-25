import { useEffect, useState } from 'react';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { showToast, useBooksStore, useGoalsStore, useMindMapsStore, useQuickAddStore, useUiFocusStore, useVideosStore, useWebLinksStore } from '@life-manager/core';
import { Button, Dialog, Field, Input, prepareImage, Select } from '@life-manager/ui';
import { newId, parseMindMapData, type WebLinkReadLength } from '@life-manager/shared';
import type { MobileScreenId } from '../navigation';
import { addPdf } from '../library/addPdf';
import { ShareIntent, type Shared, type SharedFile } from './shareIntent';

const isYouTube = (url: string) => /^https?:\/\/([\w-]+\.)?(youtube\.com|youtu\.be)\//i.test(url);
const drop = (file: SharedFile) => void Filesystem.deleteFile({ path: file.fileName, directory: Directory.Data }).catch(() => {});

type Asking = { kind: 'link'; url: string } | { kind: 'pdf' | 'image'; file: SharedFile };

/** Takes in what's shared from other apps. A video link is saved at once; everything else asks one
 * thing first, and nothing is stored until it's answered. */
export function ShareCapture({ onNavigate }: { onNavigate: (s: MobileScreenId) => void }) {
  const [asking, setAsking] = useState<Asking | null>(null);

  useEffect(() => {
    const receive = (shared: Shared) => {
      if (shared.error) showToast(shared.error, { tone: 'error' });
      else if (shared.fileName) {
        const file = shared as SharedFile;
        setAsking((before) => {
          if (before && before.kind !== 'link') drop(before.file);
          return { kind: file.mimeType === 'application/pdf' ? 'pdf' : 'image', file };
        });
      } else if (shared.text) {
        // Often a title and a link, or a whole sentence.
        const url = shared.text.match(/https?:\/\/\S+/)?.[0];
        if (!url) useQuickAddStore.getState().openQuickAdd({ text: shared.text, kind: 'inbox' });
        else if (isYouTube(url)) void useVideosStore.getState().addVideo({ url, kind: 'video' }).then(() => onNavigate('library'));
        else setAsking({ kind: 'link', url });
      }
    };
    const listener = ShareIntent.addListener('shared', receive);
    return () => void listener.then((l) => l.remove());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!asking) return null;
  const close = () => setAsking(null);
  const discard = () => {
    if (asking.kind !== 'link') drop(asking.file);
    close();
  };
  const done = (to: MobileScreenId) => {
    close();
    onNavigate(to);
  };
  if (asking.kind === 'link') return <LinkDialog url={asking.url} onClose={close} onSaved={() => done('library')} />;
  if (asking.kind === 'pdf') return <PdfDialog key={asking.file.fileName} file={asking.file} onDiscard={discard} onSaved={() => done('library')} />;
  return <ImageDialog key={asking.file.fileName} file={asking.file} onDiscard={discard} onSaved={(to) => (drop(asking.file), done(to))} />;
}

function LinkDialog({ url, onClose, onSaved }: { url: string; onClose: () => void; onSaved: () => void }) {
  const save = async (length: WebLinkReadLength) => {
    onSaved();
    await useWebLinksStore.getState().addWebLink(url, undefined, undefined, length);
  };
  return (
    <Dialog open onClose={onClose} title="Save this link">
      <div className="space-y-3">
        <p className="truncate text-xs text-muted">{url}</p>
        <p className="text-sm">Is this a short read or a long one?</p>
        <div className="flex gap-2">
          <Button className="flex-1 justify-center" variant="outline" onClick={() => void save('short')}>
            Short read
          </Button>
          <Button className="flex-1 justify-center" onClick={() => void save('long')}>
            Long read
          </Button>
        </div>
        <Button variant="ghost" className="w-full justify-center" onClick={onClose}>
          Don't save
        </Button>
      </div>
    </Dialog>
  );
}

function PdfDialog({ file, onDiscard, onSaved }: { file: SharedFile; onDiscard: () => void; onSaved: () => void }) {
  const [title, setTitle] = useState(file.name.replace(/\.pdf$/i, '') || 'Shared PDF');
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    if (!useBooksStore.getState().loaded) await useBooksStore.getState().fetchBooks();
    await addPdf(title.trim(), file.fileName);
    onSaved();
  };
  return (
    <Dialog open onClose={onDiscard} title="Add this PDF to Library" savesAsYouGo>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Field label="Title">
          <Input value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onDiscard}>
            Don't save
          </Button>
          <Button type="submit" disabled={!title.trim() || saving}>
            Add to Library
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

/** Pictures live in two places in this app: on a mind map, and as a goal's picture. */
function ImageDialog({ file, onDiscard, onSaved }: { file: SharedFile; onDiscard: () => void; onSaved: (to: MobileScreenId) => void }) {
  const { maps, loaded: mapsLoaded, fetchMaps } = useMindMapsStore();
  const { goals, loaded: goalsLoaded, fetchGoals } = useGoalsStore();
  const [src, setSrc] = useState('');
  const [target, setTarget] = useState('map:');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!mapsLoaded) void fetchMaps();
    if (!goalsLoaded) void fetchGoals();
    Filesystem.readFile({ path: file.fileName, directory: Directory.Data })
      .then(({ data }) => setSrc(`data:${file.mimeType};base64,${data as string}`))
      .catch(() => setError("That picture can't be read."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      const [kind, id] = target.split(':');
      const image = await prepareImage(src, kind === 'goal' ? 800 : undefined);
      if (kind === 'goal') {
        await useGoalsStore.getState().updateGoal(id, { imageUrl: image.src });
        useUiFocusStore.getState().setGoalFocus(id);
        return onSaved('goals');
      }
      const store = useMindMapsStore.getState();
      const map = store.maps.find((m) => m.id === id) ?? (await store.createMap(file.name.replace(/\.\w+$/, '') || 'Shared picture'));
      const data = parseMindMapData(map.data);
      // Under everything that's there already.
      const x = data.nodes.length ? Math.min(...data.nodes.map((n) => n.x)) : 0;
      const y = data.nodes.length ? Math.max(...data.nodes.map((n) => n.y + n.height)) + 40 : 0;
      await store.saveData(map.id, { ...data, nodes: [...data.nodes, { id: newId(), type: 'image', x, y, width: image.width, height: image.height, src: image.src, color: 'default' }] });
      useUiFocusStore.getState().setMindMapFocus(map.id);
      onSaved('mindMaps');
    } catch {
      setSaving(false);
      setError("That picture can't be used.");
    }
  };

  return (
    <Dialog open onClose={onDiscard} title="Save this picture" savesAsYouGo>
      <div className="space-y-4">
        {src && <img src={src} alt="" className="max-h-56 w-full rounded-xl object-contain" />}
        <Field label="Put it in">
          <Select value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="map:">A new mind map</option>
            {maps.length > 0 && (
              <optgroup label="Mind maps">
                {maps.map((m) => (
                  <option key={m.id} value={`map:${m.id}`}>
                    {m.title}
                  </option>
                ))}
              </optgroup>
            )}
            {goals.length > 0 && (
              <optgroup label="As a goal's picture">
                {goals.map((g) => (
                  <option key={g.id} value={`goal:${g.id}`}>
                    {g.title}
                  </option>
                ))}
              </optgroup>
            )}
          </Select>
        </Field>
        {error && <p className="text-sm text-red-500">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onDiscard}>
            Don't save
          </Button>
          <Button onClick={() => void save()} disabled={!src || saving}>
            Save
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
