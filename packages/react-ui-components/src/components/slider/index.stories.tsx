import React, { useState } from 'react';

import type { Meta, StoryObj } from '@storybook/react';
import { Slider, SliderProps } from './';
import './styles.js';

const meta: Meta<typeof Slider> = {
  component: Slider,
};

type Story = StoryObj<typeof Slider>;

interface ValueSliderProps extends Omit<SliderProps, 'value' | 'onInput'> {
  label: string;
  initialValue: number;
}

// A slider that shows its current value, to see how the slider affects the number
const ValueSlider: React.FC<ValueSliderProps> = ({ label, initialValue, ...sliderProps }) => {
  const [value, setValue] = useState(initialValue);

  return (
    <>
      <div>
        {label}: <b>{value}</b>
      </div>
      <Slider
        {...sliderProps}
        value={value}
        onInput={(e): void => {
          setValue(e.detail.value);
        }}
      />
    </>
  );
};

export const sliderStory: Story = {
  render: () => (
    <>
      <ValueSlider label="Basic" initialValue={50} min={0} max={100} />
      <ValueSlider label="Discrete" initialValue={30} discrete min={0} max={100} />
      <ValueSlider
        label="Discrete with markers"
        initialValue={20}
        discrete
        displayMarkers
        min={0}
        max={100}
      />
    </>
  ),
};

export const sliderSizeStory: Story = {
  render: () => (
    <>
      <ValueSlider
        label="Default (--slider-track-height: 2px, --slider-thumb-scale: 0.571 = 12px thumb)"
        initialValue={40}
        min={0}
        max={100}
        step={1}
      />
      <ValueSlider
        label="Thick track (--slider-track-height: 8px)"
        initialValue={60}
        min={0}
        max={100}
        step={1}
        style={{ '--slider-track-height': '8px' } as React.CSSProperties}
      />
      <ValueSlider
        label="Big thumb (--slider-thumb-scale: 1)"
        initialValue={30}
        min={0}
        max={100}
        step={1}
        style={{ '--slider-thumb-scale': 1 } as React.CSSProperties}
      />
      <ValueSlider
        label="Thick track and big thumb, discrete"
        initialValue={70}
        discrete
        min={0}
        max={100}
        step={1}
        style={{ '--slider-track-height': '6px', '--slider-thumb-scale': 0.9 } as React.CSSProperties}
      />
    </>
  ),
};

export default meta;
