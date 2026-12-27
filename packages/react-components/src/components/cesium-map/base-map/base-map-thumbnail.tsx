import React, { useEffect, useState } from 'react';
import { Box } from '../../box';
import { IBaseMapStatusFlags, BaseMapStatus, BaseMapStatusThumb } from '../base-map-status';

interface BaseMapThumbnailProps {
  className: string;
  src?: string;
  alt: string;
  title?: string;
  onClick?: () => void;
  fallbackColor: string;
  /** When given, the thumbnail is drawn with the default / preview / broken badges. */
  statuses?: IBaseMapStatusFlags;
  statusTitles?: Partial<Record<BaseMapStatus, string>>;
}

export const BaseMapThumbnail: React.FC<BaseMapThumbnailProps> = ({ className, src, alt, title, onClick, fallbackColor, statuses, statusTitles }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const withStatusBadges = (thumbnail: JSX.Element): JSX.Element =>
    statuses ? (
      <BaseMapStatusThumb className="mc-baseMapThumbnail-statuses" titles={statusTitles} {...statuses}>
        {thumbnail}
      </BaseMapStatusThumb>
    ) : (
      thumbnail
    );

  if (!src || failed) {
    return withStatusBadges(
      <Box
        className={className}
        style={{ backgroundColor: fallbackColor, aspectRatio: '1 / 1' }}
        title={title}
        onClick={onClick}
        role="img"
        aria-label={alt}
      />
    );
  }

  return withStatusBadges(<img className={className} src={src} alt={alt} title={title} onClick={onClick} onError={() => setFailed(true)} />);
};
