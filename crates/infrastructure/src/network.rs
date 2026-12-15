use async_trait::async_trait;
use if_addrs::{IfAddr, Ifv4Addr};
use open_robot_app::{AppError, LocalNetworkPort};
use open_robot_domain::{LocalNetwork, Subnet};

#[derive(Debug, Default, Clone, Copy)]
pub struct SystemNetworkInterfaces;

#[async_trait]
impl LocalNetworkPort for SystemNetworkInterfaces {
    async fn list_ipv4_networks(&self) -> Result<Vec<LocalNetwork>, AppError> {
        tokio::task::spawn_blocking(|| {
            let interfaces =
                if_addrs::get_if_addrs().map_err(|error| AppError::Network(error.to_string()))?;
            let mut networks = Vec::new();

            for interface in interfaces {
                if interface.is_loopback() {
                    continue;
                }
                let IfAddr::V4(Ifv4Addr { ip, netmask, .. }) = interface.addr else {
                    continue;
                };
                let Ok(subnet) = Subnet::from_netmask(ip, netmask) else {
                    continue;
                };
                networks.push(LocalNetwork {
                    interface_name: interface.name,
                    subnet,
                });
            }

            Ok(networks)
        })
        .await
        .map_err(|error| AppError::Network(error.to_string()))?
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn the_computer_itself_is_not_a_network() {
        let networks = SystemNetworkInterfaces
            .list_ipv4_networks()
            .await
            .expect("networks");
        for network in networks {
            assert!(!network.interface_name.is_empty());
            assert!(!network.subnet.broadcast_address().is_loopback());
        }
    }
}
