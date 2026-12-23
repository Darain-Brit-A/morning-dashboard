import { Cloud, CloudFog, CloudLightning, CloudRain, CloudSun, Moon, Snowflake, Sun } from 'lucide-react';
import type { Weather } from '../shared/types.ts';

export function describe({ code, isDay }: Pick<Weather, 'code' | 'isDay'>) {
  if (code === 0) return { text: 'Clear', Icon: isDay ? Sun : Moon };
  if (code <= 2) return { text: 'Partly cloudy', Icon: CloudSun };
  if (code === 3) return { text: 'Overcast', Icon: Cloud };
  if (code <= 48) return { text: 'Fog', Icon: CloudFog };
  if (code <= 67 || (code >= 80 && code <= 82)) return { text: 'Rain', Icon: CloudRain };
  if (code <= 86) return { text: 'Snow', Icon: Snowflake };
  return { text: 'Thunderstorm', Icon: CloudLightning };
}
