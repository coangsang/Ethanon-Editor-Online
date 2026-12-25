import { SpriteList } from '../panels/SpriteList';
import { PickerDialog } from './PickerDialog';

interface SpritePickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (sprite: string) => void;
  currentSprite: string | null;
}

export function SpritePickerModal({ isOpen, onClose, onSelect, currentSprite }: SpritePickerModalProps) {
  if (!isOpen) return null;

  return (
    <PickerDialog title="Select Sprite" onClose={onClose}>
      <SpriteList
        headerMode="embedded"
        selectedSprite={currentSprite || undefined}
        onSelectSprite={(sprite) => {
          onSelect(sprite.relativePath || sprite.name);
        }}
      />
    </PickerDialog>
  );
}
