import React, { useState } from 'react';

import type { Meta, StoryObj } from '@storybook/react';
import { Slider } from './';
import './styles.js';

const meta: Meta<typeof Slider> = {
  component: Slider,
};

type Story = StoryObj<typeof Slider>;

const SliderStory: React.FC = () => {
  const [basic, setBasic] = useState(50);
  const [discrete, setDiscrete] = useState(30);
  const [markers, setMarkers] = useState(20);

  return (
    <>
      <Slider value={basic} min={0} max={100} onInput={(e): void => setBasic(e.detail.value)} />
      <Slider
        discrete
        value={discrete}
        min={0}
        max={100}
        step={1}
        onInput={(e): void => setDiscrete(e.detail.value)}
      />
      <Slider
        discrete
        displayMarkers
        value={markers}
        min={0}
        max={100}
        step={10}
        onInput={(e): void => setMarkers(e.detail.value)}
      />
    </>
  );
};

export const sliderStory: Story = {
  render: () => <SliderStory />,
};

const SizeStory: React.FC = () => {
  const [thin, setThin] = useState(40);
  const [thick, setThick] = useState(60);
  const [bigThumb, setBigThumb] = useState(30);
  const [both, setBoth] = useState(70);

  return (
    <>
      <div>Default (--slider-track-height: 2px, --slider-thumb-scale: 0.571 = 12px thumb)</div>
      <Slider value={thin} onInput={(e): void => setThin(e.detail.value)} />
      <div>Thick track (--slider-track-height: 8px)</div>
      <Slider
        style={{ '--slider-track-height': '8px' } as React.CSSProperties}
        value={thick}
        onInput={(e): void => setThick(e.detail.value)}
      />
      <div>Big thumb (--slider-thumb-scale: 1)</div>
      <Slider
        style={{ '--slider-thumb-scale': 1 } as React.CSSProperties}
        value={bigThumb}
        onInput={(e): void => setBigThumb(e.detail.value)}
      />
      <div>Thick track and big thumb, discrete</div>
      <Slider
        discrete
        style={{ '--slider-track-height': '6px', '--slider-thumb-scale': 0.9 } as React.CSSProperties}
        value={both}
        onInput={(e): void => setBoth(e.detail.value)}
      />
    </>
  );
};

export const sliderSizeStory: Story = {
  render: () => <SizeStory />,
};

export default meta;
