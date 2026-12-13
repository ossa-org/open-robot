use std::net::Ipv4Addr;

use crate::DomainError;

const MAX_SCAN_PREFIX_LENGTH: u8 = 24;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Subnet {
    address: Ipv4Addr,
    prefix_length: u8,
}

impl Subnet {
    pub fn new(address: Ipv4Addr, prefix_length: u8) -> Result<Self, DomainError> {
        if prefix_length > 32 {
            return Err(DomainError::InvalidPrefixLength(prefix_length));
        }
        Ok(Self {
            address,
            prefix_length,
        })
    }

    pub fn from_netmask(address: Ipv4Addr, netmask: Ipv4Addr) -> Result<Self, DomainError> {
        let mask_bits = u32::from(netmask);
        let prefix_length = mask_bits.leading_ones();
        if prefix_length + mask_bits.trailing_zeros() != 32 {
            return Err(DomainError::InvalidNetmask(netmask));
        }
        let prefix_length =
            u8::try_from(prefix_length).map_err(|_| DomainError::InvalidNetmask(netmask))?;
        Self::new(address, prefix_length)
    }

    pub fn address(self) -> Ipv4Addr {
        self.address
    }

    pub fn prefix_length(self) -> u8 {
        self.prefix_length
    }

    pub fn broadcast_address(self) -> Ipv4Addr {
        Ipv4Addr::from(u32::from(self.address) | !prefix_mask(self.prefix_length))
    }

    pub fn scan_targets(self) -> Vec<Ipv4Addr> {
        let scan_prefix = self.prefix_length.max(MAX_SCAN_PREFIX_LENGTH);
        let mask = prefix_mask(scan_prefix);
        let network = u32::from(self.address) & mask;
        let broadcast = network | !mask;
        let first_host = network.saturating_add(1);
        let last_host = broadcast.saturating_sub(1);

        (first_host..=last_host)
            .map(Ipv4Addr::from)
            .filter(|candidate| *candidate != self.address)
            .collect()
    }
}

fn prefix_mask(prefix_length: u8) -> u32 {
    if prefix_length == 0 {
        0
    } else {
        u32::MAX << (32 - u32::from(prefix_length))
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LocalNetwork {
    pub interface_name: String,
    pub subnet: Subnet,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn netmask_converts_to_prefix_length() {
        let subnet = Subnet::from_netmask(
            Ipv4Addr::new(192, 168, 1, 20),
            Ipv4Addr::new(255, 255, 255, 0),
        )
        .expect("contiguous mask");
        assert_eq!(subnet.prefix_length(), 24);
        assert_eq!(subnet.broadcast_address(), Ipv4Addr::new(192, 168, 1, 255));
    }

    #[test]
    fn non_contiguous_netmask_is_rejected() {
        let result =
            Subnet::from_netmask(Ipv4Addr::new(10, 0, 0, 1), Ipv4Addr::new(255, 0, 255, 0));
        assert_eq!(
            result,
            Err(DomainError::InvalidNetmask(Ipv4Addr::new(255, 0, 255, 0)))
        );
    }

    #[test]
    fn scan_targets_exclude_network_broadcast_and_own_address() {
        let subnet = Subnet::new(Ipv4Addr::new(192, 168, 1, 20), 24).expect("valid prefix");
        let targets = subnet.scan_targets();
        assert_eq!(targets.len(), 253);
        assert_eq!(targets.first(), Some(&Ipv4Addr::new(192, 168, 1, 1)));
        assert_eq!(targets.last(), Some(&Ipv4Addr::new(192, 168, 1, 254)));
        assert!(!targets.contains(&Ipv4Addr::new(192, 168, 1, 20)));
    }

    #[test]
    fn wide_subnet_scan_is_limited_to_surrounding_slash_24() {
        let subnet = Subnet::new(Ipv4Addr::new(10, 20, 30, 40), 16).expect("valid prefix");
        let targets = subnet.scan_targets();
        assert_eq!(targets.len(), 253);
        assert!(targets.iter().all(|ip| ip.octets()[..3] == [10, 20, 30]));
    }

    #[test]
    fn invalid_prefix_is_rejected() {
        assert_eq!(
            Subnet::new(Ipv4Addr::LOCALHOST, 33),
            Err(DomainError::InvalidPrefixLength(33))
        );
    }
}
