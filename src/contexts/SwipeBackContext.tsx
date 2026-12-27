import React, { createContext, useCallback, useContext, useRef, useState } from 'react';

interface SwipeBackContextType {
  canSwipeBack: boolean;
  setCanSwipeBack: (val: boolean, handler?: (() => void) | null) => void;
  triggerSwipeBack: () => boolean;
}

const SwipeBackContext = createContext<SwipeBackContextType>({
  canSwipeBack: false,
  setCanSwipeBack: () => {},
  triggerSwipeBack: () => false,
});

export const SwipeBackProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [canSwipeBack, setCanSwipeBackState] = useState(false);
  const handlerRef = useRef<(() => void) | null>(null);

  const setCanSwipeBack = useCallback((val: boolean, handler?: (() => void) | null) => {
    setCanSwipeBackState(val);
    handlerRef.current = val ? (handler ?? null) : null;
  }, []);

  const triggerSwipeBack = useCallback(() => {
    if (handlerRef.current) {
      handlerRef.current();
      return true;
    }
    return false;
  }, []);

  return (
    <SwipeBackContext.Provider value={{ canSwipeBack, setCanSwipeBack, triggerSwipeBack }}>
      {children}
    </SwipeBackContext.Provider>
  );
};

export const useSwipeBack = () => useContext(SwipeBackContext);
