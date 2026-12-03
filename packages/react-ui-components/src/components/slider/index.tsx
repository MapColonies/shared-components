/* eslint-disable @typescript-eslint/no-explicit-any */
import { forwardRef } from 'react';
import { SliderHTMLProps, Slider as RMWCSlider, SliderProps as RMWCSliderProps } from '@rmwc/slider';
import { ExtractProps } from '../typeHelpers';

type SliderPropsWithHtml = SliderHTMLProps & RMWCSliderProps;

export interface SliderProps extends ExtractProps<typeof RMWCSlider> {}

export const Slider = forwardRef<any, SliderProps & SliderPropsWithHtml>((props, ref) => {
  return <RMWCSlider ref={ref} {...props} />;
}) as React.ForwardRefExoticComponent<SliderProps & SliderPropsWithHtml>;
