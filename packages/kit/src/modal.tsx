// React Native's Modal is a window of its own. What draws "above everything" (kit Dialog and Toast,
// any react-native-paper Portal) went to the window behind it and opened unseen. This one has room
// for them inside, and Back closes the dialog on top before the Modal. Hatch's own screens use it,
// and apps get it as react-native's Modal (app/src/runtime/modals.ts): nobody has to know.
import React from 'react';
import { Modal as RNModal, type ModalProps } from 'react-native';
import { Portal } from 'react-native-paper';

type Close = () => void;
const Dialogs = React.createContext<Close[] | null>(null);

export function Modal({ children, onRequestClose, ...props }: ModalProps) {
  const [open] = React.useState<Close[]>(() => []);
  return (
    <RNModal {...props} onRequestClose={(e) => (open.length ? open[open.length - 1]() : onRequestClose?.(e))}>
      <Dialogs.Provider value={open}>
        <Portal.Host>{children}</Portal.Host>
      </Dialogs.Provider>
    </RNModal>
  );
}

/** For a dialog: inside a Modal, Back asks the Modal and nobody else (paper listens to the screen's). */
export function useBackInModal(visible: boolean, close: Close) {
  const open = React.useContext(Dialogs);
  const last = React.useRef(close);
  last.current = close;
  React.useEffect(() => {
    if (!open || !visible) return;
    const mine = () => last.current();
    open.push(mine);
    return () => void open.splice(open.indexOf(mine), 1);
  }, [open, visible]);
}
